import { contentModelSchema } from './content-schema';
import bundledModel from '../public/stocksync-model.json';

/** Last-known-valid copy of the public model, compiled in so a failed model request never blanks the app. */
export const bundledContentModel = contentModelSchema.parse(bundledModel);
