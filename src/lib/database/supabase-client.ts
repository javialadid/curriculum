import { supabase } from '@/lib/supabase'
import type { DatabaseClient, TableOperations, DatabaseResult } from './types'

// Avoid `any` generics on supabase.from — treat the builder as a loosely typed chain.
type SupabaseQuery = {
  select: (columns?: string) => SupabaseFilter
}

type SupabaseFilter = {
  eq: (column: string, value: unknown) => SupabaseFilter
  limit: (count: number) => SupabaseFilter
  single: () => Promise<{ data: unknown; error: { message: string } | null }>
  then?: (
    onfulfilled?: (value: { data: unknown; error: { message: string } | null }) => unknown
  ) => Promise<unknown>
}

class SupabaseTableOperations<T> implements TableOperations<T> {
  private query: SupabaseQuery | SupabaseFilter

  constructor(table: string) {
    this.query = supabase.from(table) as unknown as SupabaseQuery
  }

  select(columns?: string): TableOperations<T> {
    this.query = (this.query as SupabaseQuery).select(columns)
    return this
  }

  eq(column: string, value: unknown): TableOperations<T> {
    this.query = (this.query as SupabaseFilter).eq(column, value)
    return this
  }

  limit(count: number): TableOperations<T> {
    this.query = (this.query as SupabaseFilter).limit(count)
    return this
  }

  async single(): Promise<DatabaseResult<T>> {
    const { data, error } = await (this.query as SupabaseFilter).single()

    if (error) {
      return { data: null, error: error.message }
    }

    return { data: data as T, error: null }
  }

  async execute(): Promise<DatabaseResult<T[]>> {
    const result = await Promise.resolve(
      this.query as unknown as PromiseLike<{
        data: unknown
        error: { message: string } | null
      }>
    )
    const { data, error } = result

    if (error) {
      return { data: null, error: error.message }
    }

    return { data: data as T[], error: null }
  }
}

export class SupabaseDatabaseClient implements DatabaseClient {
  from<T = Record<string, unknown>>(table: string): TableOperations<T> {
    return new SupabaseTableOperations<T>(table)
  }
}

// Export singleton instance
export const databaseClient = new SupabaseDatabaseClient()
