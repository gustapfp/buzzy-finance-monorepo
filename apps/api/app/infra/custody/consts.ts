export const ALGORITHM = "aes-256-gcm";
export const VERSION = "v1";
export const KEY_BYTES = 32;
export const IV_BYTES = 12;
export const TAG_BYTES = 16;
// The value of .env.development, which is public. infra/prod/deploy.sh refuses the same one.
export const DEVELOPMENT_KEY = "YnV6enktbG9jYWwtb25seS1ub3QtcHJvZHVjdGlvbiE=";
