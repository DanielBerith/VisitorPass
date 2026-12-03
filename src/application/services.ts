import { AuditService } from "./audit/audit-service.js";
import { DenyListService } from "./people/deny-list-service.js";
import { HostService } from "./people/host-service.js";
import { VisitorTypeService } from "./people/visitor-type-service.js";
import type { AppUnitOfWork, Repositories } from "./repositories.js";
import { EvacuationService } from "./sites/evacuation-service.js";
import { SiteService } from "./sites/site-service.js";
import { CheckInService } from "./visits/check-in-service.js";
import { VisitReportService } from "./visits/visit-report-service.js";
import { VisitService } from "./visits/visit-service.js";

export interface Services {
  sites: SiteService;
  evacuations: EvacuationService;
  hosts: HostService;
  visitorTypes: VisitorTypeService;
  denyList: DenyListService;
  visits: VisitService;
  checkIns: CheckInService;
  reports: VisitReportService;
  audit: AuditService<Repositories>;
}

export function createServices(uow: AppUnitOfWork): Services {
  return {
    sites: new SiteService(uow),
    evacuations: new EvacuationService(uow),
    hosts: new HostService(uow),
    visitorTypes: new VisitorTypeService(uow),
    denyList: new DenyListService(uow),
    visits: new VisitService(uow),
    checkIns: new CheckInService(uow),
    reports: new VisitReportService(uow),
    audit: new AuditService(uow),
  };
}
