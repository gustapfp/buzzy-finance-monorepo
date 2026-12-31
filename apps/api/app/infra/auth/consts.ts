import { PERMISSIONS } from "./authorization";
import type { Permission } from "./authorization";

// What every way in grants: activation by link and each Google path.
export const SIGNED_IN_PERMISSIONS: Permission[] = [
  PERMISSIONS.CREATE_OWN_SESSION,
  PERMISSIONS.CREATE_OWN_PLUGGY_CONNECTION,
];
