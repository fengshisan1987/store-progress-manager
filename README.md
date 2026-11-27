# store-progress-manager
筹建管理系统
# Test auto deploy

## Independent contract and store records

The contract and store detail modules use `backend/independent-data.json`; they do not read or write construction-progress records. Store records may reference contracts in this independent dataset. Column rules, row versions, request receipts and deleted-record archives are stored in the same private file.

Deployment packages contain code only. Seed the independent dataset once from the reviewed private import, with mode 0600 and ownership matching the backend process. Never replace an existing independent dataset during code updates. Back up live business data, accounts, announcements and server configuration before restarting only `store-progress-api`. Preserve port 3004 and the existing production proxy settings.

The new API requires a token issued by the existing login endpoint. Existing browser sessions may need to sign in again once. Only administrators can access the independent records; column-rule changes require a super administrator.
