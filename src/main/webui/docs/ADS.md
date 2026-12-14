# Advertising activation

Advertising is disabled by default. Before enabling it, review current Google AdSense and Privacy & messaging policies, regional consent requirements, and the deployed CSP. Verify the site and app use distinct HTTPS origins and that the public origin has no legacy sensitive document storage. The app must remain free of ad scripts and document data must never be sent to advertising or analytics.

Configure Google Privacy & messaging (Funding Choices) for the publisher, including a certified TCF message where required. Set `VITE_ADS_ENABLED=true`, `VITE_ADSENSE_PUBLISHER_ID=ca-pub-...` (the actual 16-digit publisher ID), and `VITE_ADSENSE_UNIT_A`, `VITE_ADSENSE_UNIT_B`, optionally `VITE_ADSENSE_UNIT_C`, to actual numeric unit IDs. Missing or invalid IDs are ignored. Build and deploy the site and its generated `_headers` on the public origin. A valid publisher ID generates ads.txt even if ads are disabled. Do not enable Auto ads: placement is restricted to homepage slots.

Before release, test consent acceptance, rejection and changes, CMP and ad-blocker failures, unfilled inventory, responsive layout and deployed headers in the target regions. Google may change its required domains or integration; review its current documentation and policies at activation. These settings do not establish that advertising is active.
