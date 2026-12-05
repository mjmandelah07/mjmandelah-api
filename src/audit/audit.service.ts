import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { IsDateString, IsOptional } from 'class-validator';
import { createdAtRange } from '../common/dates';
import { pageOf, paging, PageQueryDto } from '../common/page';
import { PrismaService } from '../prisma/prisma.service';

export class ActivityQueryDto extends PageQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: {
    actorId?: string | null;
    actorName: string;
    actorRole?: Role | null;
    method: string;
    path: string;
    action: string;
  }) {
    await this.prisma.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        actorName: entry.actorName,
        actorRole: entry.actorRole ?? null,
        method: entry.method,
        path: entry.path,
        action: entry.action,
      },
    });
  }

  async list(query: ActivityQueryDto) {
    const { page, pageSize, skip, take } = paging(query);
    const createdAt = createdAtRange(query.from, query.to);
    const where: Prisma.AuditLogWhereInput = createdAt ? { createdAt } : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, skip, take, orderBy: { createdAt: 'desc' } }),
      this.prisma.auditLog.count({ where }),
    ]);
    return pageOf(rows, total, page, pageSize);
  }
}
