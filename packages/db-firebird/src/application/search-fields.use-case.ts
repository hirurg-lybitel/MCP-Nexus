import type { FieldMatch, ISchemaReader } from '../ports/ISchemaReader';

export class SearchFieldsUseCase {
  constructor(private readonly schemaReader: ISchemaReader) {}

  run(query: string, tableName?: string, limit?: number): Promise<FieldMatch[]> {
    return this.schemaReader.searchFields(query, tableName, limit);
  }
}
