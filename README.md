# store-progress-manager
筹建管理系统
# Test auto deploy

## Independent contract and store records

The contract and store detail modules use `backend/independent-data.json`; they do not read or write construction-progress records. Store records may reference contracts in this independent dataset. Column rules, row versions, request receipts and deleted-record archives are stored in the same private file.

Deployment packages contain code only. Seed the independent dataset once from the reviewed private import, with mode 0600 and ownership matching the backend process. Never replace an existing independent dataset during code updates. Back up live business data, accounts, announcements and server configuration before restarting only `store-progress-api`. Preserve port 3004 and the existing production proxy settings.

The new API requires a token issued by the existing login endpoint. Existing browser sessions may need to sign in again once. Only administrators can access the independent records; column-rule changes require a super administrator.

## Equipment detail and PDF import

The equipment popup stores each shop's equipment quantities, suppliers and prices in
`_finance._equipmentItems` and calculates the existing initial cost and quote totals.
PDF import accepts file selection or drag and drop. Matched items use the file's quantities;
only price differences offer a price choice. Unmatched items can be selected for import,
with missing prices left blank for completion in the equipment editor.

Deploy the equipment scripts, stylesheet, `backend/equipment-catalog.js` and `vendor/pdfjs`
together with the updated backend, permission UI, sync client and HTML. The catalog is
served only through the permission-checked API. Deploy the matching backup `export.cjs`
to `/opt/jd-full-backup` so the settlement workbook includes an equipment detail sheet.
Code releases must preserve all runtime JSON files, accounts and existing sessions.
