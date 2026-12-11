# Release checklist

- [ ] Integrate the staged files into the Desktop checkout and generate the shared npm lockfile. Run type checks, lint, tests, website build and both regression builds against that combined tree.
- [ ] Browser-test the production output at desktop, tablet and mobile widths. Run accessibility and keyboard checks, reduced motion, dark/light, links and image requests. Test the demo's three modes, pause/resume, reset, cue layouts and direction controls.
- [ ] Confirm the deployed production revision, account flows and Studio → Live transfer. Replace the historical Studio editor crop and verify every public screenshot.
- [ ] On Meta Ray-Ban Display, check installation link/QR, launcher icon, both input methods, readability, session expiry and playback recovery. Confirm actual Explore availability and change installation copy if applicable.
- [ ] Configure and verify contact addresses and approve legal text with the operator and counsel. Verify anonymous HTTP 200 for `/privacy`, `/terms` and `/data-deletion`. Confirm production contact and deletion response procedures.
- [ ] Approve GitHub push and production deploy. Create Pages project, check build watch paths and verify preview. Attach apex/www, confirm DNS/TLS/redirect and check Studio and Live production domains.
- [ ] In Meta's Web Apps developer/publishing portal submit the production Live URL and the approved legal URLs if requested. Use the [Meta Web Apps submission page](https://developers.meta.com/wearables/web-apps-submission/) for showcase submission. Verify ownership using Meta's assigned process and review submission status. Keep separate any Meta app listing or access review.

## Email routing and replies

Proposed aliases are `hello@oculyr.app`, `support@oculyr.app`, `privacy@oculyr.app`, `legal@oculyr.app` and `security@oculyr.app`. In the Cloudflare zone, open Email Routing, verify receiving inboxes and add custom addresses. Review the existing MX records before enabling routing. If there is already a mail provider for this domain, add aliases there instead of replacing its MX records. Confirm who triages each inbox, then test external mail delivery to every alias.

Forwarding supplies inbound delivery. For replies using an Oculyr From address, configure send-as on a domain mailbox provider or an authenticated outbound service that supports the intended correspondence. Configure that provider's SPF/DKIM and align DMARC. Test visible From, reply-to, delivery and authentication from outside the domain. Publish only verified channels.

[Cloudflare Email Service](https://developers.cloudflare.com/email-service/)
