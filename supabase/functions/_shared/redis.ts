export type SlidingWindowResult = {
  allowed: boolean;
  remaining: number;
  resetAtMs: number;
  member?: string;
};

export type DualSlidingWindowResult = {
  allowed: boolean;
  blockedBy?: 1 | 2;
  remaining: number;
  resetAtMs: number;
};

export interface UpstashRedisClient {
  get(key: string): Promise<string | null>;
  setEx(key: string, ttlSeconds: number, value: string): Promise<void>;
  setNxEx(key: string, ttlSeconds: number, value: string): Promise<boolean>;
  getDel(key: string): Promise<string | null>;
  releaseLockIfOwner(key: string, expectedValue: string): Promise<boolean>;
  zRem(key: string, member: string): Promise<void>;
  compareAndAdvanceCounter(key: string, newSignCount: number, ttlSeconds: number): Promise<boolean>;
  slidingWindowLimit(
    key: string,
    limit: number,
    windowSeconds: number,
    nowMs?: number,
  ): Promise<SlidingWindowResult>;
  dualSlidingWindowLimit(
    primaryKey: string,
    secondaryKey: string,
    primaryLimit: number,
    secondaryLimit: number,
    windowSeconds: number,
    nowMs?: number,
  ): Promise<DualSlidingWindowResult>;
}

const COMPARE_AND_ADVANCE_COUNTER_LUA = `
local key = KEYS[1]
local new_count = tonumber(ARGV[1])
local ttl_sec = tonumber(ARGV[2])
local raw = redis.call('GET', key)
if not raw then
  return 0
end
local ok, decoded = pcall(cjson.decode, raw)
if not ok or type(decoded) ~= 'table' or type(decoded.signCount) ~= 'number' then
  return 0
end
if new_count <= decoded.signCount then
  return 0
end
decoded.signCount = new_count
redis.call('SET', key, cjson.encode(decoded), 'EX', ttl_sec)
return 1
`;

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local cutoff = now - window_ms

redis.call('ZREMRANGEBYSCORE', key, 0, cutoff)
local count = redis.call('ZCARD', key)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local reset_at = now + window_ms
  if oldest[2] then
    reset_at = tonumber(oldest[2]) + window_ms
  end
  return {0, 0, reset_at}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window_ms)
local remaining = limit - (count + 1)
return {1, remaining, now + window_ms}
`;

const DUAL_SLIDING_WINDOW_LUA = `
local key1 = KEYS[1]
local key2 = KEYS[2]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local limit1 = tonumber(ARGV[3])
local limit2 = tonumber(ARGV[4])
local member = ARGV[5]
local cutoff = now - window_ms

redis.call('ZREMRANGEBYSCORE', key1, 0, cutoff)
local count1 = redis.call('ZCARD', key1)
if count1 >= limit1 then
  local oldest = redis.call('ZRANGE', key1, 0, 0, 'WITHSCORES')
  local reset_at = now + window_ms
  if oldest[2] then
    reset_at = tonumber(oldest[2]) + window_ms
  end
  return {0, 1, 0, reset_at}
end

redis.call('ZREMRANGEBYSCORE', key2, 0, cutoff)
local count2 = redis.call('ZCARD', key2)
if count2 >= limit2 then
  local oldest = redis.call('ZRANGE', key2, 0, 0, 'WITHSCORES')
  local reset_at = now + window_ms
  if oldest[2] then
    reset_at = tonumber(oldest[2]) + window_ms
  end
  return {0, 2, 0, reset_at}
end

redis.call('ZADD', key1, now, member)
redis.call('PEXPIRE', key1, window_ms)
redis.call('ZADD', key2, now, member)
redis.call('PEXPIRE', key2, window_ms)

local rem1 = limit1 - (count1 + 1)
local rem2 = limit2 - (count2 + 1)
local remaining = rem1 < rem2 and rem1 or rem2
return {1, 0, remaining, now + window_ms}
`;

export function createUpstashRedisClient(
  restUrl: string,
  restToken: string,
  fetchImpl: typeof fetch = fetch,
): UpstashRedisClient {
  const parsedUrl = new URL(restUrl);
  if (parsedUrl.protocol !== "https:") {
    throw new Error("UPSTASH_REDIS_REST_URL must use https://");
  }
  const baseUrl = parsedUrl.toString().replace(/\/+$/, "");

  async function command<T>(args: Array<string | number>): Promise<T> {
    const res = await fetchImpl(baseUrl, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${restToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    });

    if (!res.ok) {
      throw new Error(`Upstash Redis HTTP ${res.status}`);
    }

    const payload = (await res.json()) as { result?: T; error?: string };
    if (payload.error) {
      throw new Error(`Upstash Redis error: ${payload.error}`);
    }
    return payload.result as T;
  }

  return {
    async get(key: string): Promise<string | null> {
      const result = await command<string | null>(["GET", key]);
      return result ?? null;
    },

    async setEx(key: string, ttlSeconds: number, value: string): Promise<void> {
      await command<string>(["SET", key, value, "EX", Math.max(1, Math.floor(ttlSeconds))]);
    },

    async setNxEx(key: string, ttlSeconds: number, value: string): Promise<boolean> {
      const result = await command<string | null>([
        "SET",
        key,
        value,
        "EX",
        Math.max(1, Math.floor(ttlSeconds)),
        "NX",
      ]);
      return result === "OK";
    },

    async getDel(key: string): Promise<string | null> {
      const result = await command<string | null>(["GETDEL", key]);
      return result ?? null;
    },

    async releaseLockIfOwner(key: string, expectedValue: string): Promise<boolean> {
      const result = await command<number>([
        "EVAL",
        "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
        1,
        key,
        expectedValue,
      ]);
      return Number(result) === 1;
    },

    async zRem(key: string, member: string): Promise<void> {
      await command<number>(["ZREM", key, member]);
    },

    async compareAndAdvanceCounter(
      key: string,
      newSignCount: number,
      ttlSeconds: number,
    ): Promise<boolean> {
      const result = await command<number>([
        "EVAL",
        COMPARE_AND_ADVANCE_COUNTER_LUA,
        1,
        key,
        Math.floor(newSignCount),
        Math.max(1, Math.floor(ttlSeconds)),
      ]);
      return Number(result) === 1;
    },

    async slidingWindowLimit(
      key: string,
      limit: number,
      windowSeconds: number,
      nowMs = Date.now(),
    ): Promise<SlidingWindowResult> {
      const windowMs = Math.max(1, Math.floor(windowSeconds * 1000));
      const nonceBytes = new Uint8Array(8);
      crypto.getRandomValues(nonceBytes);
      const uniqueSuffix = Array.from(nonceBytes, (b) => b.toString(16).padStart(2, "0")).join("");
      const member = `${nowMs}:${uniqueSuffix}`;

      const raw = await command<[number, number, number]>([
        "EVAL",
        SLIDING_WINDOW_LUA,
        1,
        key,
        nowMs,
        windowMs,
        limit,
        member,
      ]);

      const allowed = Number(raw[0]) === 1;
      return {
        allowed,
        remaining: Math.max(0, Number(raw[1] ?? 0)),
        resetAtMs: Number(raw[2] ?? nowMs + windowMs),
        member: allowed ? member : undefined,
      };
    },

    async dualSlidingWindowLimit(
      primaryKey: string,
      secondaryKey: string,
      primaryLimit: number,
      secondaryLimit: number,
      windowSeconds: number,
      nowMs = Date.now(),
    ): Promise<DualSlidingWindowResult> {
      const windowMs = Math.max(1, Math.floor(windowSeconds * 1000));
      const nonceBytes = new Uint8Array(8);
      crypto.getRandomValues(nonceBytes);
      const uniqueSuffix = Array.from(nonceBytes, (b) => b.toString(16).padStart(2, "0")).join("");
      const member = `${nowMs}:${uniqueSuffix}`;

      const raw = await command<[number, number, number, number]>([
        "EVAL",
        DUAL_SLIDING_WINDOW_LUA,
        2,
        primaryKey,
        secondaryKey,
        nowMs,
        windowMs,
        primaryLimit,
        secondaryLimit,
        member,
      ]);

      const allowed = Number(raw[0]) === 1;
      const blockedByRaw = Number(raw[1] ?? 0);
      return {
        allowed,
        blockedBy: blockedByRaw === 1 ? 1 : blockedByRaw === 2 ? 2 : undefined,
        remaining: Math.max(0, Number(raw[2] ?? 0)),
        resetAtMs: Number(raw[3] ?? nowMs + windowMs),
      };
    },
  };
}
