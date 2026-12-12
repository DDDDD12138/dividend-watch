// Allow a cold group to read and write every entry and fetch at least one page.
export const FREE_SUBREQUESTS = 50
const WORKER_INVOCATIONS = 32
export const MAX_SUMMARY_GROUP_SIZE = Math.floor((FREE_SUBREQUESTS - 1) / 2)
// The public Worker occupies one invocation.
export const MAX_SUMMARY_CODES =
  (WORKER_INVOCATIONS - 1) * MAX_SUMMARY_GROUP_SIZE
