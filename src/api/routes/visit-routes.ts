import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Services } from "../../application/services.js";
import { actorOf, created, idParam } from "../http.js";

export function visitRoutes(app: FastifyInstance, { visits, checkIns, reports }: Services): void {
  const base = "/api/visits";
  const one = `${base}/:id`;
  app.get(base, async (request) => visits.list(request.query));
  app.get(one, async (request) => visits.get(idParam(request)));
  app.post(base, async (request, reply) => created(reply, base, await visits.register(actorOf(request), request.body)));
  app.post("/api/group-visits", async (request, reply) => reply.code(201).send(await visits.registerGroup(actorOf(request), request.body)));
  app.put(one, async (request) => visits.change(actorOf(request), idParam(request), request.body));
  app.post(`${one}/cancel`, async (request) => visits.cancel(actorOf(request), idParam(request)));
  app.post(`${one}/check-in`, async (request) => checkIns.checkIn(actorOf(request), idParam(request)));
  app.post(`${one}/check-out`, async (request) => checkIns.checkOut(actorOf(request), idParam(request)));
  app.post(`${one}/extend`, async (request) => checkIns.extend(actorOf(request), idParam(request), request.body));
  app.get("/api/visit-totals", async (request) => reports.totals(request.query));
}

export function doorRoutes(app: FastifyInstance, { checkIns }: Services): void {
  const badge = "/api/badges/:code";
  const codeOf = (request: FastifyRequest) => (request.params as { code: string }).code;
  app.get(badge, async (request) => checkIns.badge(codeOf(request)));
  app.post(`${badge}/check-out`, async (request) => checkIns.checkOutBadge(actorOf(request), codeOf(request)));
  app.get("/api/denials", async (request) => checkIns.denials(request.query));
  app.post("/api/overstay-checks", async (request) => checkIns.flagOverstays(actorOf(request)));
}
