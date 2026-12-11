# Porkbun and DNS

## Check delegation first

Run `dig +short NS oculyr.app`. Compare the result with the nameservers in the Cloudflare zone overview and the Porkbun domain details. Repository history records Cloudflare delegation as of the earlier app launch. Confirm the current result before any changes.

## Cloudflare is authoritative

1. Leave registration and nameservers at Porkbun. In Cloudflare, confirm the zone is Active and export its records. Note current apex and www targets and TTLs.
2. Verify the Studio/Live subdomains and any companion `www.studio` and `www.live` records. Keep their records and existing Pages domain associations.
3. Use Pages Custom domains to attach the apex and www. If an apex or www parking record conflicts, first verify the exact host and existing purpose, save its value for rollback, and replace only the conflicting website record after approval.
4. Confirm DNS targets match the assigned Pages project. Add the canonical redirect as shown in [Cloudflare](CLOUDFLARE.md).
5. Wait for both custom domains and certificates to show Active. Check `dig +short oculyr.app` and `dig +short www.oculyr.app`. Proxied records can return Cloudflare IPs.
6. Run `curl -I https://oculyr.app/` and `curl -I 'https://www.oculyr.app/guides?test=1'`. The latter should send visitors to `https://oculyr.app/guides?test=1`. Check Studio and Live over HTTPS immediately before and after the change.

## Porkbun or another provider is authoritative

Cloudflare Pages requires a Cloudflare zone for the apex domain. With external DNS, a Pages subdomain can use a CNAME after attachment in Pages. For the requested apex, plan a DNS migration.

1. Export the authoritative zone and note original nameservers, TTLs, DNSSEC/DS status, MX, SPF, DKIM, DMARC, verification, CAA, SRV, wildcard and delegated-subdomain records. Confirm the Studio and Live targets directly with the existing projects.
2. Add the domain to Cloudflare and reproduce the zone. Compare each record manually. Keep email, service verification and other non-HTTP endpoints DNS only where applicable. A DNS scan may omit records.
3. Coordinate DNSSEC with both providers. If switching DNS operators, follow Cloudflare's DNSSEC migration instructions and remove a stale parent DS as required before delegation. After migration, re-enable DNSSEC and publish the correct new DS deliberately.
4. In Porkbun Domain Management update nameservers to the exact two assigned to the Cloudflare zone when approved. Keep a record of the old delegation and maintain the old DNS zone through propagation.
5. Verify business email, validation records and both production app domains. Proceed with the Cloudflare-authoritative steps above after the zone is Active.

If TLS is pending, check delegation and CAA, confirm the domain was added in Pages before configuring CNAME, review conflicting records and check for redirects or access policies blocking domain verification. Roll back the specific apex/www edit if resulting behavior is wrong.

[Cloudflare custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) · [Cloudflare nameserver setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/) · [Porkbun nameserver help](https://kb.porkbun.com/article/22-how-to-change-nameservers)
