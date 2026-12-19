/**
 * Three kinds of users:
 *  - platform_owner: runs the platform, above every company. Creates companies and sets their global settings.
 *                    Their account, rights and log are closed to every company user.
 *  - company_owner:  "Super Administrator": manages one company (sites, users, rights, settings). Sees all sites.
 *  - user:           works in the sites given to them, with the permissions given per site
 *                    (HR, timekeepers, management: see ROLE_TEMPLATES in access.ts).
 */
export const USER_ROLES = ['platform_owner', 'company_owner', 'user'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ROLE_LABELS: Record<UserRole, string> = {
  platform_owner: 'Platform Owner',
  company_owner: 'Super Administrator',
  user: 'User',
};
