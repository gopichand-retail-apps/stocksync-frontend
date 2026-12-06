import { StrictMode, useEffect } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentProvider } from './content';
import { useContent } from './content-context';
import { bundledContentModel } from './content-bundled';
import { contentModelSchema, dataString, type Translate } from './content-schema';
import modelJson from '../public/stocksync-model.json?raw';

const validModel: unknown = JSON.parse(modelJson);
const NOTICE = 'Showing the built-in text because the latest copy could not be loaded.';

function ContentProbe() {
  const { model, t } = useContent();
  return (
    <output>
      {t('app.name')} · {dataString(model, 'api.port')}
    </output>
  );
}

function TranslationProbe({ onTranslate }: { onTranslate: (translate: Translate) => void }) {
  const { t } = useContent();
  useEffect(() => onTranslate(t), [onTranslate, t]);
  return <span>Translations ready</span>;
}

function response(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('ContentProvider', () => {
  it('loads the validated model and exposes translation/data helpers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(validModel)));
    render(
      <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
        <ContentProbe />
      </ContentProvider>,
    );

    expect(await screen.findByText('StockSync · 5402')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en-US');
    expect(document.title).toBe('StockSync | Inventory operations');
  });

  it('shares the initial model request across StrictMode effect replay', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(validModel));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <StrictMode>
        <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
          <ContentProbe />
        </ContentProvider>
      </StrictMode>,
    );

    expect(await screen.findByText('StockSync · 5402')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('updates rendered copy and document metadata when the model locale changes', async () => {
    const model = contentModelSchema.parse(validModel);
    const localizedModel = {
      ...model,
      locale: 'fr-FR',
      messages: {
        ...model.messages,
        'app.name': 'StockSync FR',
        'meta.title': 'StockSync | Operations de stock',
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(localizedModel)));

    render(
      <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
        <ContentProbe />
      </ContentProvider>,
    );

    expect(await screen.findByText('StockSync FR · 5402')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('fr-FR');
    expect(document.title).toBe(localizedModel.messages['meta.title']);
  });

  it('renders the copy bundled at build time with a polite banner when the model cannot be used', async () => {
    const model = contentModelSchema.parse(validModel);
    const unusable: [string, () => Promise<Response>][] = [
      ['a server error', async () => response({}, 500)],
      ['unreadable JSON', async () => new Response('not-json', { status: 200 })],
      ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
      ['a failed schema check', async () => response({ ...model, messages: { 'meta.title': 'x' } })],
      ['another app id', async () => response({ ...model, appId: 'other-app' })],
      ['missing metadata', async () => response({ ...model, messages: { ...model.messages, 'meta.title': '' } })],
    ];

    for (const [label, answer] of unusable) {
      vi.stubGlobal('fetch', vi.fn(answer));
      const view = render(
        <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
          <ContentProbe />
        </ContentProvider>,
      );

      expect(await screen.findByText('StockSync · 5402'), label).toBeInTheDocument();
      const banner = screen.getByText(NOTICE).closest('[role="status"]');
      expect(banner, label).toHaveTextContent(model.messages['content.fallback.notice'] ?? '');
      expect(screen.getByRole('button', { name: model.messages['content.fallback.retry'] })).toBeEnabled();
      expect(document.title).toBe(model.messages['meta.title']);
      view.unmount();
    }
  });

  it('keeps no-store on both the first load and the retry', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({}, 500)).mockResolvedValue(response(validModel));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
        <ContentProbe />
      </ContentProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) expect(init).toMatchObject({ cache: 'no-store' });
  });

  it('swaps in the fresh model and removes the banner when Retry succeeds', async () => {
    const model = contentModelSchema.parse(validModel);
    const fresh = {
      ...model,
      messages: { ...model.messages, 'app.name': 'StockSync Fresh', 'meta.title': 'StockSync | Fresh copy' },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response({}, 503)).mockResolvedValueOnce(response(fresh)));
    render(
      <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
        <ContentProbe />
      </ContentProvider>,
    );
    expect(await screen.findByText('StockSync · 5402')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('StockSync Fresh · 5402')).toBeInTheDocument();
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(document.title).toBe('StockSync | Fresh copy');
  });

  it('keeps the banner, the bundled copy and a usable Retry when Retry fails again', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({}, 500))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(response(validModel));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
        <ContentProbe />
      </ContentProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByText('StockSync · 5402')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  });

  it('disables Retry while the refetch is in flight', async () => {
    let finish: (value: Response) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(response({}, 500))
        .mockImplementationOnce(() => new Promise<Response>((resolve) => (finish = resolve))),
    );
    render(
      <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
        <ContentProbe />
      </ContentProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('button', { name: 'Retrying…' })).toBeDisabled();
    finish(response(validModel));
    await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  });

  it('shows the alert when no bundled copy matches the requested app', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({}, 500)));
    render(
      <ContentProvider appId="other-app" modelUrl="/stocksync-model.json">
        <ContentProbe />
      </ContentProvider>,
    );

    expect(await screen.findByRole('alert')).toHaveAttribute('aria-busy', 'false');
    expect(screen.queryByText(/StockSync · 5402/)).toBeNull();
  });

  it('bundles a last-known-valid copy of the public model that passes the same schema', () => {
    expect(contentModelSchema.safeParse(JSON.parse(modelJson)).success).toBe(true);
    expect(bundledContentModel).toEqual(contentModelSchema.parse(validModel));
    expect(bundledContentModel.messages['content.fallback.notice']).toBeTruthy();
    expect(bundledContentModel.messages['content.fallback.retry']).toBeTruthy();
  });

  it('rejects a content model missing receipt recovery copy', () => {
    const model = contentModelSchema.parse(validModel);
    delete model.messages['operation.receipt.awaiting'];
    expect(contentModelSchema.safeParse(model).success).toBe(false);
  });

  it('rejects a content model missing the fallback banner copy', () => {
    for (const key of ['content.fallback.notice', 'content.fallback.retry', 'content.fallback.retrying']) {
      const model = contentModelSchema.parse(validModel);
      delete model.messages[key];
      expect(contentModelSchema.safeParse(model).success, key).toBe(false);
    }
  });

  it('aborts the content request on unmount', async () => {
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.signal instanceof AbortSignal) requestSignal = init.signal;
        return new Promise<Response>(() => undefined);
      }),
    );
    const { unmount } = render(
      <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
        <ContentProbe />
      </ContentProvider>,
    );
    await waitFor(() => expect(requestSignal).toBeDefined());

    unmount();
    await waitFor(() => expect(requestSignal?.aborted).toBe(true));
  });

  it('reports missing translation keys and placeholder values', async () => {
    let translate: Translate | undefined;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(validModel)));
    render(
      <ContentProvider appId="stocksync" modelUrl="/stocksync-model.json">
        <TranslationProbe
          onTranslate={(value) => {
            translate = value;
          }}
        />
      </ContentProvider>,
    );
    await screen.findByText('Translations ready');

    expect(() => translate?.('missing.key')).toThrow('CONTENT_KEY_MISSING:missing.key');
    expect(() => translate?.('login.connectionUnavailable')).toThrow('CONTENT_VALUE_MISSING:port');
  });
});
