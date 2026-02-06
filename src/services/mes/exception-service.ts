import { MesExceptionStatus, Prisma } from "@prisma/client";

export type MesExceptionSort = "createdAt" | "updatedAt" | "severity" | "ackDueAt" | "resolveDueAt";

export interface MesExceptionCursorAnchor {
  createdAt: string;
  exceptionId: string;
}

export interface MesExceptionListFilter {
  line: string;
  status?: MesExceptionStatus;
  machineId?: string;
  workOrderId?: string;
  ownerUserId?: string;
  includeSnoozed: boolean;
  search?: string;
  cursor?: MesExceptionCursorAnchor | null;
}

export function buildMesExceptionListWhere(
  filter: MesExceptionListFilter,
  now: Date = new Date()
): Prisma.MesExceptionWhereInput {
  const clauses: Prisma.MesExceptionWhereInput[] = [{ line: filter.line }];

  if (filter.status) {
    clauses.push({ status: filter.status });
  }
  if (filter.machineId) {
    clauses.push({ machineId: filter.machineId });
  }
  if (filter.workOrderId) {
    clauses.push({ workOrderId: filter.workOrderId });
  }
  if (filter.ownerUserId) {
    clauses.push({ ownerUserId: filter.ownerUserId });
  }
  if (!filter.includeSnoozed) {
    clauses.push({
      OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }]
    });
  }

  const search = filter.search?.trim();
  if (search) {
    clauses.push({
      OR: [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { type: { contains: search, mode: "insensitive" } }
      ]
    });
  }

  if (filter.cursor) {
    const cursorCreatedAt = new Date(filter.cursor.createdAt);
    clauses.push({
      OR: [{ createdAt: { lt: cursorCreatedAt } }, { createdAt: cursorCreatedAt, id: { lt: filter.cursor.exceptionId } }]
    });
  }

  return {
    AND: clauses
  };
}

export function buildMesExceptionOrderBy(
  sort: MesExceptionSort
): Prisma.MesExceptionOrderByWithRelationInput | Array<Prisma.MesExceptionOrderByWithRelationInput> {
  if (sort === "updatedAt") {
    return [{ updatedAt: "desc" }, { id: "desc" }];
  }
  if (sort === "ackDueAt") {
    return [{ ackDueAt: "asc" }, { createdAt: "desc" }, { id: "desc" }];
  }
  if (sort === "resolveDueAt") {
    return [{ resolveDueAt: "asc" }, { createdAt: "desc" }, { id: "desc" }];
  }
  return [{ createdAt: "desc" }, { id: "desc" }];
}

export function buildMesExceptionTake(sort: MesExceptionSort, limit: number): number {
  return sort === "createdAt" ? limit + 1 : limit;
}
