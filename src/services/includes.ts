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
