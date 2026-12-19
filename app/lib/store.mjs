// Picks the storage backend: DynamoDB when TABLE_NAME is set (on AWS),
// otherwise an in-memory store (local development and tests).

export class ConflictError extends Error {
  constructor() {
    super('The group changed while we were saving. Try again.');
    this.code = 'CONFLICT';
  }
}

export class GoneError extends Error {
  constructor() {
    super('That person is no longer in the group.');
    this.code = 'GONE';
  }
}

export async function getStore() {
  if (process.env.TABLE_NAME) {
    const { createDynamoStore } = await import('./store-dynamo.mjs');
    return createDynamoStore(process.env.TABLE_NAME);
  }
  const { createMemoryStore } = await import('./store-memory.mjs');
  return createMemoryStore({ file: process.env.LOCAL_DB_FILE });
}
