# Oculyr website

The public site is an independent Astro npm workspace under `apps/website`. The supported production checkout uses Node 24. The website has no server runtime, API keys or dependency on the Studio or Live backends.

1. Apply the website files and the four website scripts to the Oculyr monorepo. See [integration](DEPLOYMENT.md).
2. Run `npm install` from the repository root to generate the updated shared lockfile. Review the diff and use `npm ci` for subsequent reproducible installs.
3. Run `npm run dev:website`. Astro prints its local address, normally `http://localhost:4321/`.
4. Run `npm run test:website`, `npm run lint -w apps/website`, `npm run typecheck -w apps/website` and `npm run build:website`.
5. Run `npm run preview:website` and check the generated site.

See [content](CONTENT_GUIDE.md), [user guides](USER_GUIDES.md), [deployment](DEPLOYMENT.md) and the [release checklist](RELEASE_CHECKLIST.md).

Run `npm exec -w apps/website -- playwright install chromium` followed by `npm run test:browser -w apps/website` after building. The suite covers desktop and mobile layouts, axe scans, playback and screenshots under `apps/website/test-results`.
