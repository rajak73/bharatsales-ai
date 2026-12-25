# BharatSales AI - Business Rules Catalogue

## BR-001: Tenant Isolation
All business data MUST be tenant-isolated. Every query MUST include organization_id filter derived from the authenticated token. Client-supplied tenant IDs are ignored.

## BR-002: Geofence Verification
Outlet check-in is evaluated server-side using:
1. Stored outlet GPS coordinates
2. Reported device GPS coordinates
3. Configured geofence radius (default 5m)
4. GPS accuracy tolerance

Decision: Verified / Retry / Exception / Blocked

An outlet saved without coordinates (or with the old 0,0 placeholder) is not
geotagged yet. Its first check-in with GPS accuracy of 50 m or better saves
the rep's position as the outlet location (`Visit.geotaggedOutlet`); until
then check-ins are allowed and recorded as unverified (`isWithinGeofence: false`).

## BR-003: GPS Accuracy Storage
GPS accuracy and exception reason MUST be stored with every geofence decision for audit purposes.

## BR-004: GST Calculation
- **Intra-state supply** (fulfilling state = place of supply): CGST + SGST
- **Inter-state supply**: IGST only
- Tax rates come from effective-dated SKU tax master
- Rounding: line-level or document-level per policy

## BR-005: Tax Rate Effective Dating
Product tax rates are effective-dated. The rate applied to an order/invoice is the rate effective on the transaction date. Historical transactions retain the rate used at the time.

## BR-006: Credit Exposure Calculation
```
Projected Exposure = Current Outstanding
                   + Unbilled Delivered Value
                   + Open-Order Value
                   + New Order Value
                   - Unapplied Approved Receipts

If Projected Exposure > Credit Limit → Hold_Credit (unless override authorized)
```
Open orders are the outlet's orders in Submitted, Pending_Approval, Hold_Credit,
Hold_Stock, Approved or Dispatched: anything that can still be approved and
shipped. The same set counts toward the assigned distributor's limit.

Unbilled delivered value is the outlet's Delivered and Partial_Delivery orders
that have no invoice yet. A Partial_Delivery counts only the quantities its
dispatch recorded as delivered (the whole order if there are no delivery
details). Once an order is invoiced, its amount is part of Current Outstanding
instead. This term applies to the outlet only, not to the distributor's limit.

Only Delivered and Partial_Delivery orders can be invoiced, and a
Partial_Delivery is invoiced for the same delivered quantities, so the amount
moves from unbilled delivered value to Current Outstanding unchanged.

## BR-007: Overdue Invoice Blocking
If any invoice exceeds overdue tolerance:
- Block new orders, OR
- Hold for approval
Based on tenant policy configuration.

## BR-008: Batch Allocation Rules
- Batch-controlled allocation CANNOT use expired or blocked stock
- Manual batch selection requires permission AND reason
- Allocation must respect minimum shelf-life policy

## BR-009: FEFO Allocation
First-Expired-First-Out is the default for expiry-controlled products. The system selects the earliest valid expiry date that satisfies minimum shelf-life policy.

## BR-010: Stock Quantity Derivation
Stock quantity is ALWAYS derived from immutable stock movements. Never from a freely editable quantity field.

## BR-011: Payment Reversal
Payment approval changes outstanding. Reversal creates compensating entries — approved receipts are NEVER deleted.

## BR-012: Target Achievement Basis
Target achievement uses the transaction status configured as "eligible" by tenant policy (Submitted, Confirmed, Dispatched, Delivered, or Invoiced).

## BR-013: Offline Mutation Requirements
Every offline mutation MUST include:
- Idempotency key
- Device timestamp
- Server-estimated timestamp
- Master-data version references
- Schema version

## BR-014: Beat Plan Versioning
Published beat plan versions are immutable. Edits create a new version. Draft plans are invisible to representatives.

## BR-015: Outlet History Retention
Closed/merged outlets retain full history and are NEVER hard-deleted. Merged records redirect to canonical outlet.

## BR-016: AI Recommendation Guardrails
- Show reason for every recommendation
- Store rule/model version
- Show confidence/range
- Never silently add products
- Never auto-blacklist outlets
- Never auto-discipline employees

## BR-017: Export Auditing
All exports and sensitive data access are audited with actor, timestamp, scope, and record count.

## BR-018: Status Change Recording
Every status change stores: actor, timestamp, reason, source, and previous/new state.

## BR-019: Order Idempotency
Order submission uses Idempotency-Key header. Retries with the same key return the original result — never create duplicates.

## BR-020: Duplicate Payment Detection
System detects duplicate payment references within the same tenant and flags for review before approval.

## BR-021: Scheme Stacking Rules
Schemes have configurable stacking rules. Without explicit stacking approval, only the highest-eligible benefit applies.

## BR-022: Minimum Price Policy
Orders below minimum price require authorization per configured approval hierarchy.

## BR-023: Partial Fulfillment
Partial dispatch creates backorder or closes remaining quantity according to outlet and company policy.

## BR-024: Daily Run Rate
```
Required Daily Run Rate = (Period Target - Eligible Achieved Value) / Remaining Working Days
```

## BR-025: Visit Trust Signals
Visit verification considers: distance, GPS accuracy, server/device time difference, device integrity, duration, evidence, route consistency, and travel anomalies.

## BR-026: Order Approval Settings
Two tenant settings (Settings page) send a new order to Pending_Approval:
- **Order approval threshold**: the order's grand total is above it.
- **Discount authority**: a line's discount, as a percentage of its value, is
  above the authority plus the discount of the scheme applied to the line
  (if the line qualifies for that scheme and the scheme is running: switched
  on, and today in IST falls within its validFrom..validUntil days, both
  included). The apps apply the best running scheme (BR-021). A scheme that
  ended before an offline order synced does not reject the order; its
  discount is simply judged against the authority alone.

A blank setting turns its rule off. The approval request lists every reason
the order needs approval, alongside BR-022 minimum price and MOQ exceptions.

The settings are stored on the tenant. The onboarding wizard's company and
policy steps write them there too, so values chosen during onboarding apply
at once, and the Settings page shows a setting that was never saved as blank.

An order waiting for approval has not had its BR-006 credit check yet. When a
manager approves it, from Approvals or on the order itself, the check runs: an
order over a credit limit goes to Hold_Credit instead.
