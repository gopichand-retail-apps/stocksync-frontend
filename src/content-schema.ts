import { z } from 'zod';

const receiptMessageKeys = [
  'operation.receipt.awaiting',
  'operation.receipt.recovery',
  'operation.receipt.retry',
  'operation.receipt.rejected',
  'operation.receipt.recorded',
  'operation.receipt.selectedLocation',
  'operation.receipt.viewMovement',
  'operation.receipt.inspectLedger',
  'operation.receipt.loadingLedger',
  'operation.receipt.ledgerUnavailable',
  'operation.receipt.movementUnavailable',
  'operation.receipt.retryLookup',
  'operation.retry',
  'operation.retryRejected',
  'operation.writeRecovery',
  'operation.refreshCount',
  'errors.COUNT_STALE',
  'content.fallback.notice',
  'content.fallback.retry',
  'content.fallback.retrying',
];

export const contentModelSchema = z
  .object({
    version: z.literal(1),
    appId: z.string().min(1),
    locale: z.string().min(2),
    messages: z
      .record(z.string(), z.string())
      .refine(
        (messages) => receiptMessageKeys.every((key) => Boolean(messages[key]?.trim())),
        'Receipt messages are required',
      ),
    data: z.record(z.string(), z.unknown()),
  })
  .strict();

export type ContentModel = z.infer<typeof contentModelSchema>;
export type MessageValues = Record<string, string | number>;
export type Translate = (key: string, values?: MessageValues) => string;

function valueAtPath(root: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((value, segment) => {
    const record = z.record(z.string(), z.unknown()).safeParse(value);
    return record.success ? record.data[segment] : undefined;
  }, root);
}

export function dataString(model: ContentModel, key: string): string {
  const value = valueAtPath(model.data, key);
  if (typeof value !== 'string') throw new Error(`CONTENT_DATA_INVALID:${key}`);
  return value;
}

export function dataStringRecord(model: ContentModel, key: string): Record<string, string> {
  const parsed = z.record(z.string(), z.string()).safeParse(model.data[key]);
  if (!parsed.success) throw new Error(`CONTENT_DATA_INVALID:${key}`);
  return parsed.data;
}

export function dataStringAt(model: ContentModel, key: string, itemKey: string, field: string): string {
  const record = z.record(z.string(), z.unknown()).safeParse(model.data[key]);
  const item = record.success ? z.record(z.string(), z.unknown()).safeParse(record.data[itemKey]) : null;
  const value = item?.success ? item.data[field] : undefined;
  if (typeof value !== 'string') {
    throw new Error(`CONTENT_DATA_INVALID:${key}.${itemKey}.${field}`);
  }
  return value;
}
