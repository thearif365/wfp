import { Router } from 'express';
import { LIST_KINDS, MODULES, SETTINGS, DOC_SERIES } from '@wfp/shared';
import { prisma } from '../../db/prisma';
import { readBrand } from '../../services/brand';

/**
 * Public, read-only information the web app needs before sign-in:
 * the colour themes (for the sign-in page) and the registries (modules, lists, settings, number series).
 */
export const metaRouter = Router();

metaRouter.get('/themes', async (_req, res, next) => {
  try {
    const themes = await prisma.theme.findMany({ where: { isActive: true }, orderBy: [{ sort: 'asc' }, { name: 'asc' }] });
    res.json({ data: themes.map((t) => ({ key: t.key, name: t.name, tokens: t.tokens })) });
  } catch (e) { next(e); }
});

/** Branding (name, logo, tagline, colour, support contact, print footer) for the sign-in page and the whole app. */
metaRouter.get('/brand', async (_req, res, next) => {
  try { res.json({ data: await readBrand(prisma) }); } catch (e) { next(e); }
});

/**
 * Web app manifest, so phones can add the program to the home screen with its own name and icon and open it
 * full screen. The name follows the branding; the icons are the web app's own files (scripts/make-app-icons.ps1).
 */
metaRouter.get('/manifest.webmanifest', async (_req, res, next) => {
  try {
    const b = await readBrand(prisma);
    const color = /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : '#ffffff';
    res.type('application/manifest+json').setHeader('Cache-Control', 'no-cache');
    res.send(JSON.stringify({
      name: b.name, short_name: b.name.split(' by ')[0]!.slice(0, 20), description: b.tagline || undefined,
      start_url: '/', scope: '/', display: 'standalone', orientation: 'any', background_color: '#ffffff', theme_color: color,
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      shortcuts: [{ name: 'Daily attendance', url: '/attendance/daily' }],
    }));
  } catch (e) { next(e); }
});

metaRouter.get('/meta', (_req, res) => {
  res.json({
    data: {
      modules: MODULES,
      listKinds: LIST_KINDS.map(({ key, name, extraFields }) => ({ key, name, extraFields: extraFields ?? [] })),
      settings: SETTINGS,
      docSeries: DOC_SERIES,
    },
  });
});
