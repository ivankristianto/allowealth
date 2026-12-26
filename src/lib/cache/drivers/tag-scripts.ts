export const TAG_VERSION_TTL_SECONDS = 3600;

export const tagKey = (tag: string): string => `tag:${tag}`;
export const tagVersionKey = (tag: string): string => `tag-version:${tag}`;

export const SET_WITH_TAGS_SCRIPT = `
local key, value, ttl, tag_ttl = KEYS[1], ARGV[1], ARGV[2], ARGV[3]
local tag_count = (#KEYS - 1) / 2
for i = 1, #ARGV - 3 do
  local version = redis.call('GET', KEYS[1 + tag_count + i]) or ''
  local expected_version = ARGV[3 + i]
  if version ~= expected_version then
    return 0
  end
end
redis.call('SET', key, value, 'EX', ttl)
for i = 1, tag_count do
  local tag_set = KEYS[1 + i]
  redis.call('SADD', tag_set, key)
  redis.call('EXPIRE', tag_set, tag_ttl, 'GT')
end
return 1
`;

export const INVALIDATE_TAGS_SCRIPT = `
local new_version, version_ttl = ARGV[1], ARGV[2]
local tag_count = #KEYS / 2
for i = 1, tag_count do
  local tag_set, version_key = KEYS[i], KEYS[tag_count + i]
  for _, key in ipairs(redis.call('SMEMBERS', tag_set)) do
    redis.call('DEL', key)
  end
  redis.call('DEL', tag_set)
  redis.call('SET', version_key, new_version, 'EX', version_ttl)
end
return 1
`;
