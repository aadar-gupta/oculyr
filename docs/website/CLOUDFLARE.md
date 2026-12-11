# Cloudflare Pages

The Website uses the Direct Upload project `oculyr-website` with production branch `main`. GitHub Actions builds and checks the Website alongside Studio and Live. Each successful push to `main` publishes the current revision to its three separate Pages projects. Pull requests run the checks for all three apps.

The Website publish job uploads the tested `apps/website/dist` artifact and uses the existing `CLOUDFLARE_ACCOUNT_ID` repository variable and `CLOUDFLARE_API_TOKEN` repository secret. The token needs Cloudflare Pages write access to the account hosting all three projects.

From the project Custom domains tab, add `oculyr.app` and `www.oculyr.app`, validate both and confirm their DNS records. The www record must be proxied for the redirect below. Production legal URLs must work anonymously after release.

At the zone level, add a Single Redirect with the exact filter `http.host eq "www.oculyr.app"`. Use dynamic destination `concat("https://oculyr.app", http.request.uri.path)`, status 301 and Preserve query string. Test HTTPS, nested paths and query strings. Keep the rule scoped to this hostname so Studio and Live continue routing directly. If redirecting the Pages hostname too, use the actual project hostname and scope the redirect to production only.

[Pages Direct Upload CI](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/) · [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) · [Single Redirects](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/create-dashboard/)
