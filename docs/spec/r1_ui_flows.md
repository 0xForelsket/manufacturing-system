# R1 UI Flow Specs (Text Wireframes)

## Screen 1: Scan Entry
- Header: user identity and line context
- Primary action: `Scan Asset`
- Secondary action: `Manual Asset Lookup`
- Camera controls: `Start Camera Scan`, `Stop Camera`
- Offline status banner: queue depth + `Sync Now`

## Screen 2: Scan Context
- Top: asset badge (`Machine M-100`, line, workstation)
- Tabs: `Instructions`, `Issues`, `Forms`
- Instruction card fields: title, version, last approved timestamp
- Quick actions: `Report Issue`, `Start Checklist`, `View Audit`
- Issue card controls (supervisor+): `Assign to Me`, status selector, `Update`

## Screen 3: Instruction Detail
- Content area: versioned instruction content with step sections
- Metadata panel: version, approver, effective date
- Sticky footer CTA: `Acknowledge and Sign`

## Screen 4: Signature Modal
- Fields:
  - Meaning (fixed for action context, read-only)
  - Re-auth credential input (PIN/password)
  - Device id auto-filled
- Buttons: `Cancel`, `Sign`
- Post-success: inline confirmation with signer and timestamp

## Screen 5: Audit Timeline
- Filter row: entity, action, date range
- List row: timestamp, actor, action, entity version
- Export button: `Export CSV`

## Screen 6: Factory Feed
- Composer fields: `Type`, `Line`, optional `Machine`, `Title`, `Message`
- Feed filters: `Line`, `Type`
- Post card fields: type badge, line/machine context, message, author, timestamp
- Primary actions: `Publish Post`, `Refresh`

## Accessibility and Usability Constraints
- Minimum touch target: 44x44 px
- Body text minimum: 16 px on tablets
- High-contrast mode available
- Workflows reachable in <= 2 taps from scan context
