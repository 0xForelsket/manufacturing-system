# Standalone MES + Training UI Flows

## Screen 1: Login
- Inputs: `email`, `secret`
- Errors: invalid credential, lockout, rate limit
- Success redirect: `/mes`

## Screen 2: MES Control Deck (`/mes`)
- KPI cards by line/machine filters
- Dispatch summary and queue indicators
- Links to planner/tablet/training/audit

## Screen 3: MES Tablet (`/mes/tablet`)
- Touch-first execution workspace
- Work order + operation status actions
- Production events, quality/exception visibility

## Screen 4: MES Planner (`/mes/planner`)
- Time-grid scheduling and resequencing
- Changeover standard/run controls
- Maintenance window and PM lockout visualization

## Screen 5: Training Hub (`/training`)
- Line selector
- Published instruction library list
- Jump links to instruction detail
- Shortcut to skills matrix view

## Screen 6: Training Instruction Detail (`/training/instructions/:instructionId`)
- Published instruction content and metadata
- Signature action with re-auth modal
- Publish action (manager roles) with retraining options

## Screen 7: Skills Matrix (`/training/skills`)
- Skill definitions list
- Assignment list and status progression
- Matrix view by user x skill

## Screen 8: Audit Timeline (`/audit`)
- Filters: entity type/id, action, time window
- Immutable event list
- Scope-aware access

## Accessibility and Usability Constraints
- Minimum touch target: `44x44`
- Tablet-readable body text
- Workflow completion in <= 2 navigation steps for frequent MES and Training actions
