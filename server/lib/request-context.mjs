import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

const context = new AsyncLocalStorage();
export const requestId = () => context.getStore()?.id ?? null;
export const withRequestContext = work => context.run({ id: randomUUID() }, work);
