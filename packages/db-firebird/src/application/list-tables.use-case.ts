import type { ISchemaReader, TableInfo, TablePage } from '../ports/ISchemaReader';

export class ListTablesUseCase {
  constructor(private readonly schemaReader: ISchemaReader) {}

  run(page?: TablePage): Promise<TableInfo[]> {
    return this.schemaReader.listTables(page);
  }
}
