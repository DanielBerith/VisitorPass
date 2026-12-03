import { switchActive } from "../common/active.js";
import { AggregateRoot } from "../common/entity.js";
import { BusinessRuleError } from "../common/errors.js";
import { Guard } from "../common/guard.js";

export interface HostDetails {
  name: string;
  email: string;
  department: string | null;
}

export interface HostState extends HostDetails {
  id: number;
  version: number;
  isActive: boolean;
}

/** Somebody who receives visitors. */
export class Host extends AggregateRoot {
  static readonly TextMaxLength = 100;

  readonly state: Readonly<HostState>;
  readonly #state: HostState;

  private constructor(state: HostState) {
    super(state.id, state.version);
    this.#state = { ...state };
    this.state = this.#state;
  }

  static create(details: HostDetails): Host {
    return new Host({ id: 0, version: 0, ...checked(details), isActive: true });
  }

  static restore(state: HostState): Host {
    return new Host(state);
  }

  change(details: HostDetails): void {
    Object.assign(this.#state, checked(details));
  }

  /** <visits> are the visitors who are with the host or expected. */
  setActive(isActive: boolean, visits: number): void {
    const { name } = this.#state;
    const next = switchActive(this.#state.isActive, isActive, "Host", name);
    if (!next && visits > 0) {
      throw new BusinessRuleError("host_in_use", `${name} still has ${visits} visitors.`);
    }
    this.#state.isActive = next;
  }

  ensureActive(): void {
    if (!this.#state.isActive) {
      throw new BusinessRuleError("host_inactive", `Host ${this.#state.name} is inactive.`);
    }
  }
}

function checked({ name, email, department }: HostDetails): HostDetails {
  return {
    name: Guard.text(name, "Name", Host.TextMaxLength),
    email: checkedEmail(email),
    department: Guard.optionalText(department, "Department", Host.TextMaxLength),
  };
}

/** Emails identify people, so they are kept in lower case. */
export function checkedEmail(email: string): string {
  return Guard.text(email, "Email", Host.TextMaxLength).toLowerCase();
}
