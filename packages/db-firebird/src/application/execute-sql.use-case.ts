import type { IReadQueryExecutor, QueryParams, QueryResult, ReadQueryOptions } from '../ports/IReadQueryExecutor';

export class ExecuteSqlUseCase {
  constructor(private readonly executor: IReadQueryExecutor) {}

  run(sql: string, params?: QueryParams, options?: ReadQueryOptions): Promise<QueryResult> {
    return this.executor.execute(sql, params, options);
  }
}
