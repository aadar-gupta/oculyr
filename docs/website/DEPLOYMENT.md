# Website deployment

## Integrate into the existing checkout

The source checkout used for review was `~/Desktop/oculyr` at `09b5f75`. This session staged the implementation in `~/Developer/oculyr`, its writable workspace. From the staging workspace, copy only `apps/website`, `docs/website` and `docs/legal/REVIEW_REQUIRED.md` into the checkout. Merge the four website scripts from the staging root package file. Copy the website checks workflow and review the scoped changes to the existing quality checks workflow and scripts/deployment.test.mjs. The existing `apps/*` workspace glob already includes it. Keep the checkout's tracked lockfile and update it with root `npm install` before review. Do not copy any staged preview files or credentials.

## Publish an approved revision

1. Complete [release checks](RELEASE_CHECKLIST.md) and resolve [legal review](../legal/REVIEW_REQUIRED.md).
2. Review the diff and commit and push the approved Git revision to the existing GitHub repository. Existing projects have separate deployment automation. Check the existing workflow filters before merging.
3. Connect the new Pages project and use the [Cloudflare build configuration](CLOUDFLARE.md).
4. Verify the preview deployment and its static routes. Then attach the approved custom domains using [Porkbun and DNS setup](PORKBUN.md).
5. Verify the deployed revision, both application links, installation and the anonymous legal pages end to end. Submit the approved URLs through Meta only after those checks.

## Publish updates or roll back

Open Workers & Pages → oculyr-website → Deployments. Check the revision and build output. For a bad release, choose a known-good production deployment and use its rollback action. Verify the canonical and www URLs afterwards and revert/fix the source before another production build. Pages rollback restores static output. DNS and redirect rules are managed separately.

[Cloudflare Pages rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/)
