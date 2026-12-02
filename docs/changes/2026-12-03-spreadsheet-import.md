# Spreadsheet import · #872

Web and desktop users can bring CSV and XLSX data into an existing notebook. Each selected worksheet creates a table note through the existing import endpoint, which initializes the shared records when table storage is active. The client parses the file and sends the confirmed table values. No migration is needed.

The browser import worker loads SheetJS CE for XLSX and reuses the existing d3-dsv parser for CSV. For long numeric identifiers, it reads the original number token from the workbook parts supplied by SheetJS. The shared import API advertises the spreadsheet format and accepts the same serialized table document as the table editor.

Preflight shows populated worksheets, dimensions, preview rows, the header row and text/number mappings. Identifiers and mixed columns retain their text. Formula cells contribute only cached results. Unsupported content is identified before confirmation. The table model limits each worksheet to 2,000 records and 40 fields. A selection that would lose data at those limits must be corrected before writing.

The principal risks are identifier corruption and partial imports. Preserve original text, validate the complete selection before writing, and reuse the existing import progress and retry mechanism. Removing the entry point rolls back the feature while keeping created notes editable. Acceptance covers the issue workbook, editing, numeric sorting, filtering, CSV export and preflight edge cases. Word, PDF, PowerPoint and OCR are deferred.

Use the saved worksheet value to distinguish an actual zero from a formula with no cached value. Type inference must preserve identifiers and decimals that would lose precision on CSV export, while accepting numbers whose exported value is equivalent. After a lost create response, use the import receipt to resume without rewriting a table or duplicating records. Verify these cases using workbook fixtures and the shared-record API. Identify UTF-16 CSV by its byte order mark. If the source characters cannot be decoded, prompt for a UTF-8 copy before writing.

When a worksheet omits the number format, use its stored numeric value. Each new worker scan starts with the selected import format and releases the previous reader.
