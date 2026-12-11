# Cloudflare Pages

After approval, open Workers & Pages, create a Pages project, connect GitHub and select the Oculyr monorepo. Give Cloudflare access to that repository. Use these settings.

| Setting | Value |
| --- | --- |
| Project | `oculyr-website` |
| Production branch | `main` |
| Framework preset | Astro |
| Root directory | Repository root |
| Build command | `npm run build:website` |
| Output directory | `apps/website/dist` |
| Node | Set `NODE_VERSION` to the monorepo's validated Node 24 release |
| Application credentials | None |

In Settings → Build → Build watch paths, include `apps/website/**`, `package.json` and `package-lock.json`. Shared root dependency changes can still trigger existing workflows. The staged GitHub scope guard skips the existing release builds for website-only changes. Root manifest/lockfile changes preserve the existing release behavior. Test separate product and website-only path changes through the GitHub check and Pages deployment history. Record the Pages hostname shown by the dashboard after the first deployment.

From the project Custom domains tab, add `oculyr.app` and `www.oculyr.app`, validate both and confirm their DNS records. The www record must be proxied for the redirect below. For pre-launch reviews, restrict preview deployments if desired using dashboard access controls. Production legal URLs must work anonymously after release.

At the zone level, add a Single Redirect with the exact filter `http.host eq "www.oculyr.app"`. Use dynamic destination `concat("https://oculyr.app", http.request.uri.path)`, status 301 and Preserve query string. Test HTTPS, nested paths and query strings. Keep the rule scoped to this hostname so Studio and Live continue routing directly. If redirecting the Pages hostname too, use the actual project hostname and scope the redirect to production only.

[Build watch paths](https://developers.cloudflare.com/pages/configuration/build-watch-paths/) · [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) · [Single Redirects](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/create-dashboard/)
