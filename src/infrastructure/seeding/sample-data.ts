import { SystemActor, type Clock } from "../../application/common/ports.js";
import type { Services } from "../../application/services.js";
import { BusinessRuleError } from "../../domain/common/errors.js";
import { addHours } from "../../domain/common/dates.js";
import { ManualClock } from "../time/clocks.js";

const office = "user1";
const reception = "user2";

/** Replays a week of visits up to now, so the sample records pass the same rules as real ones. */
export async function seedSampleData(servicesAt: (clock: Clock) => Services, clock: Clock): Promise<boolean> {
  if (servicesAt(clock).sites.list({}).totalCount > 0) {
    return false;
  }
  const now = clock.now();
  const hoursAgo = (hours: number) => addHours(now, -hours);
  const past = new ManualClock(hoursAgo(7 * 24));
  const { sites, evacuations, hosts, visitorTypes, denyList, visits, checkIns } = servicesAt(past);

  const head = await sites.create(office, {
    code: "HQ",
    name: "Sample Site 1",
    maxOccupancy: 40,
    zones: ["Reception", "Offices", "Server room"],
  });
  const plant = await sites.create(office, { code: "PLANT", name: "Sample Site 2", maxOccupancy: 2, zones: ["Gate", "Workshop"] });
  const zone = (site: typeof head, index: number) => site.zones[index]?.id ?? 0;

  const guest = await visitorTypes.create(office, {
    code: "GUEST",
    name: "Guest",
    zoneIds: [zone(head, 0), zone(head, 1), zone(plant, 0)],
  });
  const contractor = await visitorTypes.create(office, {
    code: "CONTRACTOR",
    name: "Contractor",
    zoneIds: [zone(head, 0), zone(head, 2), zone(plant, 0), zone(plant, 1)],
  });
  const hostIds: number[] = [];
  for (const [index, department] of ["Sales", "Maintenance"].entries()) {
    const number = index + 1;
    hostIds.push((await hosts.create(office, { name: `Employee 00${number}`, email: `host${number}@example.com`, department })).id);
  }
  await denyList.add(office, { email: "visitor9@example.com", reason: "Didn't follow the safety rules" });

  const register = async (number: number, site: typeof head, type: typeof guest, from: number, until: number) => {
    const visit = await visits.register(office, {
      visitorName: `Visitor ${String(number).padStart(3, "0")}`,
      email: `visitor${number}@example.com`,
      company: number % 3 === 0 ? null : `Company ${number % 3 === 1 ? "A" : "B"}`,
      siteId: site.id,
      hostId: hostIds[number % hostIds.length],
      visitorTypeId: type.id,
      expectedFrom: hoursAgo(from).toISOString(),
      expectedUntil: hoursAgo(until).toISOString(),
    });
    return visit.id;
  };
  const refuse = async (visitId: number) => {
    try {
      await checkIns.checkIn(reception, visitId);
    } catch (error) {
      if (!(error instanceof BusinessRuleError)) {
        throw error;
      }
    }
  };

  for (const day of [6, 5, 4, 3, 2]) {
    const start = day * 24;
    past.set(hoursAgo(start + 2));
    const [first, second, third] = [
      await register(day, head, guest, start, start - 3),
      await register(day + 10, head, contractor, start, start - 6),
      await register(day + 20, plant, contractor, start - 1, start - 5),
    ];
    past.set(hoursAgo(start - 0.5));
    await checkIns.checkIn(reception, first);
    await checkIns.checkIn(reception, second);
    if (day % 2 === 0) {
      await refuse(third);
    }
    past.set(hoursAgo(start - 2));
    if (day !== 3) {
      await checkIns.checkIn(reception, third);
    }
    await checkIns.checkOut(reception, first);
    past.set(hoursAgo(start - 4.5));
    if (day !== 3) {
      await checkIns.checkOut(reception, third);
    }
    if (day === 2) {
      const drill = await evacuations.start(reception, head.id);
      await evacuations.markSafe(reception, drill.id, second);
      await evacuations.end(reception, drill.id);
    }
    past.set(hoursAgo(start - (day === 4 ? 7 : 5.5)));
    await checkIns.flagOverstays(SystemActor);
    await checkIns.checkOut(reception, second);
  }

  past.set(hoursAgo(6));
  const late = await register(1, head, contractor, 6, 1);
  const denied = await register(9, head, guest, 5, -2);
  const [busy, full, waiting] = [
    await register(7, plant, contractor, 4, -4),
    await register(8, plant, guest, 4, -4),
    await register(12, plant, guest, 4, -4),
  ];
  const present = await register(14, head, guest, 3, -3);
  await register(15, head, guest, -1, -4);
  await visits.cancel(office, await register(16, head, guest, -2, -5));
  await checkIns.checkIn(reception, late);
  past.set(hoursAgo(3));
  await refuse(denied);
  await checkIns.checkIn(reception, busy);
  await checkIns.checkIn(reception, full);
  await refuse(waiting);
  await checkIns.checkIn(reception, present);
  past.set(now);
  await checkIns.flagOverstays(SystemActor);
  return true;
}
