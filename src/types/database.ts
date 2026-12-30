import type { Tables } from './model'

export type Table = keyof Tables
export const tableKeys: Table[] = ['people','memberships','grades','blocks','confirmations','reports','snapshots','audit']
export const upserts = { confirmations:'membership_id,month', snapshots:'org_id,team,month' }
