# Website deployment

## Publish the first approved revision

1. Complete [release checks](RELEASE_CHECKLIST.md) and resolve [legal review](../legal/REVIEW_REQUIRED.md).
2. Review and merge the release to `main`. The required GitHub Actions checks gate three separate deployments to Cloudflare Pages for Studio, Live and Website. See the [Cloudflare configuration](CLOUDFLARE.md).
3. Verify the commit and static routes on the Pages hostname, then attach the approved custom domains using [Porkbun and DNS setup](PORKBUN.md).
4. Verify both application links, installation and the anonymous legal pages end to end. Submit the approved URLs through Meta after those checks.

## Publish updates or roll back

Open Workers & Pages → oculyr-website → Deployments. Check the revision and build output. For a bad release, choose a known-good production deployment and use its rollback action. Verify the canonical and www URLs afterwards and revert/fix the source before another production build. Pages rollback restores static output. DNS and redirect rules are managed separately.

[Cloudflare Pages rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/)
