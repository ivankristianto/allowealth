import { reportService, workspaceService } from '@/services';
import type { MemberSummaryRow, ReportData } from '@/services/report.service';
import type { Currency } from '@/lib/constants/currency';
import type { ReportState } from './report-state';

export interface MemberReportView {
  summary: MemberSummaryRow[];
  member?: { name: string; report: ReportData };
}

export async function loadMemberReport(
  workspaceId: string,
  { range, period, currency }: ReportState & { currency: Currency },
  memberId?: string
): Promise<MemberReportView | null> {
  if (!memberId) {
    return { summary: await reportService.getMemberSummary(workspaceId, period, range, currency) };
  }
  const member = (await workspaceService.getMembers(workspaceId)).find(({ id }) => id === memberId);
  if (!member) return null;

  const report =
    range === 'monthly'
      ? await reportService.getMonthlyReport(workspaceId, period, currency, memberId)
      : await reportService.getYearlyReport(workspaceId, Number(period), currency, memberId);
  return { summary: [], member: { name: member.name || member.email || 'Unknown', report } };
}
