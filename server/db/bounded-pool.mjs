// A timed-out connection is destroyed, never returned to the pool with pending
// statements or an open transaction. No automatic replay of writes/COMMIT.
const timeoutError = code => Object.assign(new Error("Database operation timed out"), { code });

export function boundPool(pool, { acquireTimeoutMs = 3000, queryTimeoutMs = 10000, transactionTimeoutMs = 15000 } = {}) {
  for (const value of [acquireTimeoutMs, queryTimeoutMs, transactionTimeoutMs]) {
    if (!Number.isSafeInteger(value) || value < 1 || value > 300000) throw new TypeError("Invalid database deadline");
  }
  const metrics = { waiting: 0, active: 0, acquisitionTimeouts: 0, statementTimeouts: 0, transactionTimeouts: 0 };

  async function getConnection() {
    metrics.waiting++;
    let expired = false, timer;
    const acquiring = Promise.resolve().then(() => pool.getConnection()).then(connection => {
      if (expired) { connection.release(); throw timeoutError("DB_ACQUIRE_TIMEOUT"); }
      return connection;
    });
    let raw;
    try {
      raw = await Promise.race([acquiring, new Promise((_, reject) => {
        timer = setTimeout(() => { expired = true; metrics.acquisitionTimeouts++; reject(timeoutError("DB_ACQUIRE_TIMEOUT")); }, acquireTimeoutMs);
      })]);
    } finally { clearTimeout(timer); metrics.waiting--; }

    metrics.active++;
    let closed = false, transactionTimer, transactionError;
    function destroy() {
      if (closed) return;
      closed = true; clearTimeout(transactionTimer); metrics.active--;
      raw.destroy();
    }
    async function run(method, args) {
      if (closed) throw transactionError || timeoutError("DB_CONNECTION_CLOSED");
      let deadline;
      try {
        return await Promise.race([Promise.resolve().then(() => raw[method](...args)), new Promise((_, reject) => {
          deadline = setTimeout(() => {
            metrics.statementTimeouts++;
            destroy(); reject(timeoutError("DB_QUERY_TIMEOUT"));
          }, queryTimeoutMs);
        })]);
      } finally { clearTimeout(deadline); }
    }
    return {
      query: (...args) => run("query", args),
      execute: (...args) => run("execute", args),
      async beginTransaction() {
        await run("beginTransaction", []);
        transactionTimer = setTimeout(() => {
          metrics.transactionTimeouts++;
          transactionError = timeoutError("DB_TRANSACTION_TIMEOUT");
          destroy();
        }, transactionTimeoutMs);
      },
      async commit() { await run("commit", []); clearTimeout(transactionTimer); },
      async rollback() { if (!closed) await run("rollback", []); clearTimeout(transactionTimer); },
      destroy,
      release() {
        if (closed) return;
        closed = true; clearTimeout(transactionTimer); metrics.active--;
        raw.release();
      }
    };
  }
  const statement = async (method, args) => {
    const connection = await getConnection();
    try { return await connection[method](...args); }
    finally { connection.release(); }
  };
  return {
    getConnection,
    query: (...args) => statement("query", args),
    execute: (...args) => statement("execute", args),
    end: () => pool.end(),
    metrics: () => ({ ...metrics })
  };
}
