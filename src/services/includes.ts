import { Prisma } from "@prisma/client";

export const userSummarySelect = Prisma.validator<Prisma.UserSelect>()({
  id: true,
  displayName: true,
  email: true
});

export const machineSummarySelect = Prisma.validator<Prisma.MachineSelect>()({
  id: true,
  name: true,
  line: true
});

export const skillSummarySelect = Prisma.validator<Prisma.SkillSelect>()({
  id: true,
  key: true,
  name: true,
  description: true,
  active: true
});

export const skillAssignmentInclude = Prisma.validator<Prisma.SkillAssignmentInclude>()({
  skill: {
    select: skillSummarySelect
  },
  assignee: {
    select: userSummarySelect
  },
  assignedBy: {
    select: userSummarySelect
  },
  completedBy: {
    select: userSummarySelect
  }
});

export const workOrderOperationInclude = Prisma.validator<Prisma.WorkOrderOperationInclude>()({
  assignedUser: {
    select: userSummarySelect
  }
});

export const workOrderBaseInclude = Prisma.validator<Prisma.WorkOrderInclude>()({
  machine: {
    select: machineSummarySelect
  },
  createdBy: {
    select: userSummarySelect
  },
  startedBy: {
    select: userSummarySelect
  },
  completedBy: {
    select: userSummarySelect
  },
  operations: {
    orderBy: {
      sequence: "asc"
    },
    include: workOrderOperationInclude
  }
});

export const mesPlannerTemplateInclude = Prisma.validator<Prisma.MesPlannerTemplateInclude>()({
  createdBy: {
    select: userSummarySelect
  },
  updatedBy: {
    select: userSummarySelect
  }
});

export const shiftHandoverTemplateInclude = Prisma.validator<Prisma.ShiftHandoverTemplateInclude>()({
  createdBy: {
    select: userSummarySelect
  },
  updatedBy: {
    select: userSummarySelect
  }
});

export const shiftHandoverExceptionSelect = Prisma.validator<Prisma.MesExceptionSelect>()({
  id: true,
  status: true,
  title: true,
  severity: true,
  createdAt: true
});

export const shiftHandoverEntryInclude = Prisma.validator<Prisma.ShiftHandoverEntryInclude>()({
  createdBy: {
    select: userSummarySelect
  },
  exception: {
    select: shiftHandoverExceptionSelect
  }
});

export const shiftHandoverSummaryInclude = Prisma.validator<Prisma.ShiftHandoverInclude>()({
  createdBy: {
    select: userSummarySelect
  },
  signedOffBy: {
    select: userSummarySelect
  },
  _count: {
    select: {
      entries: true
    }
  }
});

export const shiftHandoverDetailInclude = Prisma.validator<Prisma.ShiftHandoverInclude>()({
  ...shiftHandoverSummaryInclude,
  entries: {
    orderBy: {
      createdAt: "asc"
    },
    include: shiftHandoverEntryInclude
  }
});

export const mesExceptionInclude = Prisma.validator<Prisma.MesExceptionInclude>()({
  raisedBy: {
    select: userSummarySelect
  },
  owner: {
    select: userSummarySelect
  },
  acknowledgedBy: {
    select: userSummarySelect
  },
  resolvedBy: {
    select: userSummarySelect
  }
});

export const exceptionEscalationPolicyInclude = Prisma.validator<Prisma.ExceptionEscalationPolicyInclude>()({
  createdBy: {
    select: userSummarySelect
  },
  updatedBy: {
    select: userSummarySelect
  }
});

export const exceptionEscalationEventInclude = Prisma.validator<Prisma.ExceptionEscalationEventInclude>()({
  triggeredBy: {
    select: userSummarySelect
  },
  exception: {
    select: {
      id: true,
      status: true,
      title: true,
      severity: true,
      createdAt: true,
      line: true
    }
  }
});
