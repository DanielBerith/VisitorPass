import type { FastifyInstance } from "fastify";
import type { Services } from "../../application/services.js";
import { actorOf, created, idParam } from "../http.js";

export function siteRoutes(app: FastifyInstance, { sites, visits, reports }: Services): void {
  const base = "/api/sites";
  const one = `${base}/:id`;
  const zone = `${one}/zones/:zoneId`;
  app.get(base, async (request) => sites.list(request.query));
  app.get(one, async (request) => sites.get(idParam(request)));
  app.get(`${one}/visits`, async (request) => visits.ofSite(idParam(request), request.query));
  app.get(`${one}/on-site`, async (request) => reports.evacuationList(idParam(request)));
  app.get(`${one}/on-site/export`, async (request, reply) =>
    reply
      .type("text/csv")
      .header("content-disposition", 'attachment; filename="on-site.csv"')
      .send(reports.exportEvacuationList(idParam(request))),
  );
  app.post(base, async (request, reply) => created(reply, base, await sites.create(actorOf(request), request.body)));
  app.put(one, async (request) => sites.change(actorOf(request), idParam(request), request.body));
  app.post(`${one}/activate`, async (request) => sites.setActive(actorOf(request), idParam(request), true));
  app.post(`${one}/deactivate`, async (request) => sites.setActive(actorOf(request), idParam(request), false));
  app.post(`${one}/zones`, async (request) => sites.addZone(actorOf(request), idParam(request), request.body));
  app.put(zone, async (request) => sites.renameZone(actorOf(request), idParam(request), idParam(request, "zoneId"), request.body));
  app.delete(zone, async (request) => sites.removeZone(actorOf(request), idParam(request), idParam(request, "zoneId")));
}

export function evacuationRoutes(app: FastifyInstance, { evacuations }: Services): void {
  const base = "/api/evacuations";
  const one = `${base}/:id`;
  app.get(base, async (request) => evacuations.list(request.query));
  app.get(one, async (request) => evacuations.get(idParam(request)));
  app.post("/api/sites/:id/evacuations", async (request, reply) =>
    created(reply, base, await evacuations.start(actorOf(request), idParam(request))),
  );
  app.post(`${one}/safe/:visitId`, async (request) =>
    evacuations.markSafe(actorOf(request), idParam(request), idParam(request, "visitId")),
  );
  app.post(`${one}/end`, async (request) => evacuations.end(actorOf(request), idParam(request)));
}

export function hostRoutes(app: FastifyInstance, { hosts, visits }: Services): void {
  const base = "/api/hosts";
  const one = `${base}/:id`;
  app.get(base, async (request) => hosts.list(request.query));
  app.get(one, async (request) => hosts.get(idParam(request)));
  app.get(`${one}/visits`, async (request) => visits.ofHost(idParam(request), request.query));
  app.post(base, async (request, reply) => created(reply, base, await hosts.create(actorOf(request), request.body)));
  app.put(one, async (request) => hosts.change(actorOf(request), idParam(request), request.body));
  app.post(`${one}/activate`, async (request) => hosts.setActive(actorOf(request), idParam(request), true));
  app.post(`${one}/deactivate`, async (request) => hosts.setActive(actorOf(request), idParam(request), false));
}

export function visitorTypeRoutes(app: FastifyInstance, { visitorTypes }: Services): void {
  const base = "/api/visitor-types";
  const one = `${base}/:id`;
  app.get(base, async (request) => visitorTypes.list(request.query));
  app.get(one, async (request) => visitorTypes.get(idParam(request)));
  app.post(base, async (request, reply) => created(reply, base, await visitorTypes.create(actorOf(request), request.body)));
  app.put(one, async (request) => visitorTypes.change(actorOf(request), idParam(request), request.body));
  app.post(`${one}/activate`, async (request) => visitorTypes.setActive(actorOf(request), idParam(request), true));
  app.post(`${one}/deactivate`, async (request) => visitorTypes.setActive(actorOf(request), idParam(request), false));
}

export function denyListRoutes(app: FastifyInstance, { denyList }: Services): void {
  const base = "/api/deny-list";
  app.get(base, async (request) => denyList.list(request.query));
  app.post(base, async (request, reply) => reply.code(201).send(await denyList.add(actorOf(request), request.body)));
  app.post(`${base}/:id/lift`, async (request) => denyList.lift(actorOf(request), idParam(request)));
}
