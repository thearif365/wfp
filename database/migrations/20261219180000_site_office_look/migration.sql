-- New look: the construction themes replace the general ones. Data only; nothing is deleted.
-- Themes that nobody uses are switched off (Platform > Themes can switch them on again); the new ones come with the seed.
UPDATE "themes" SET "is_active" = false
WHERE "key" IN ('soft-grey', 'blue', 'green', 'sand', 'amber', 'terracotta', 'forest', 'brown', 'wheat', 'olive', 'teal', 'slate', 'navy', 'maroon', 'violet', 'sky', 'paper')
  AND "key" NOT IN (SELECT "theme_key" FROM "users" WHERE "theme_key" IS NOT NULL)
  AND to_jsonb("key") NOT IN (SELECT "value" FROM "platform_settings" WHERE "key" = 'defaultTheme')
  AND to_jsonb("key") NOT IN (SELECT "value" FROM "company_settings" WHERE "key" = 'defaultTheme');

-- The old starting default becomes the new one. Another choice is kept.
UPDATE "platform_settings" SET "value" = '"site-office"' WHERE "key" = 'defaultTheme' AND "value" = '"light"';
