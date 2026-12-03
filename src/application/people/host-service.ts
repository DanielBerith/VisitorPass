import { z } from "zod";
import { Host, type HostState } from "../../domain/people/host.js";
import { ConflictError } from "../common/errors.js";
import { mapPage, type Paged } from "../common/paging.js";
import { email, object, optionalText, pagingShape, parse, query, text } from "../common/validation.js";
import { found, type AppUnitOfWork, type Tx } from "../repositories.js";

const hostRequest = object({
  name: text(Host.TextMaxLength),
  email: email(Host.TextMaxLength),
  department: optionalText(Host.TextMaxLength),
});

const hostQuery = z.object({ search: query.text(), isActive: query.boolean(), ...pagingShape });

export type HostDto = Omit<HostState, "version">;

export class HostService {
  readonly #uow: AppUnitOfWork;

  constructor(uow: AppUnitOfWork) {
    this.#uow = uow;
  }

  list(input: unknown): Paged<HostDto> {
    const filter = parse(hostQuery, input);
    return this.#uow.read((tx) => mapPage(tx.hosts.list(filter), hostDto));
  }

  get(id: number): HostDto {
    return this.#uow.read((tx) => hostDto(hostWith(tx, id)));
  }

  create(actor: string, input: unknown): Promise<HostDto> {
    const request = parse(hostRequest, input);
    return this.#uow.write(actor, (tx) => {
      const host = Host.create(request);
      ensureFreeEmail(tx, host);
      tx.hosts.add(host);
      tx.save();
      return hostDto(host);
    });
  }

  change(actor: string, id: number, input: unknown): Promise<HostDto> {
    const request = parse(hostRequest, input);
    return this.#change(actor, id, (host, tx) => {
      host.change(request);
      ensureFreeEmail(tx, host);
    });
  }

  setActive(actor: string, id: number, isActive: boolean): Promise<HostDto> {
    return this.#change(actor, id, (host, tx) => host.setActive(isActive, tx.visits.countOpen({ hostId: id })));
  }

  #change(actor: string, id: number, change: (host: Host, tx: Tx) => void): Promise<HostDto> {
    return this.#uow.write(actor, (tx) => {
      const host = hostWith(tx, id);
      change(host, tx);
      return hostDto(host);
    });
  }
}

export function hostWith(tx: Tx, id: number): Host {
  return found(tx.hosts.get(id), "Host", id);
}

function ensureFreeEmail(tx: Tx, host: Host): void {
  const { email: address } = host.state;
  if (tx.hosts.emailTaken(address, host.id)) {
    throw new ConflictError(`There already is a host with the email ${address}.`);
  }
}

function hostDto(host: Host): HostDto {
  const { version: _version, ...state } = host.state;
  return { ...state, id: host.id };
}
