import { DomainError } from '../lib/errors.js';

export class ProfileService {
  constructor(private readonly db: any) {}

  async initialize(input: Record<string, unknown> = {}) {
    const { data, error } = await this.db.rpc('initialize_my_account', {
      p_display_name: input.display_name ?? null,
      p_phone_e164: input.phone_e164 ?? null,
      p_account_type: input.account_type,
      p_business_name: input.business_name ?? null,
    });
    if (error) throw error;
    return data;
  }

  /** Compte, cabinet et activités dans la même transaction (#1014). */
  async initializeEngineering(input: Record<string, unknown>) {
    const { data, error } = await this.db.rpc('initialize_my_engineering_account', {
      p_display_name: input.display_name ?? null,
      p_phone_e164: input.phone_e164 ?? null,
      p_practice_name: input.practice_name ?? null,
      p_activities: input.activities,
    });
    if (error) throw error;
    return data;
  }

  /** Compte, magasin et activités dans la même transaction (#1088). */
  async initializeSupplier(input: Record<string, unknown>) {
    const { data, error } = await this.db.rpc('initialize_my_supplier_account', {
      p_display_name: input.display_name ?? null,
      p_phone_e164: input.phone_e164 ?? null,
      p_business_name: input.business_name,
      p_activities: input.activities,
    });
    if (error?.hint === 'supplier_closed') throw new DomainError('Les comptes Fournisseur / Loueur ne sont pas encore ouverts', 'FORBIDDEN');
    if (error) throw error;
    return data;
  }

  async update(input: Record<string, unknown>) {
    const { data, error } = await this.db.rpc('update_my_profile', {
      p_display_name: input.display_name ?? null,
      p_phone_e164: input.phone_e164 ?? null,
    });
    if (error) throw error;
    return data;
  }
}
