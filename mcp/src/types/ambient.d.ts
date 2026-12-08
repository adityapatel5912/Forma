declare module "opentype.js" {
  export interface Font {
    getAdvanceWidth(text: string, fontSize?: number): number;
  }
  export function parse(buffer: ArrayBuffer): Font;
  const opentypeDefault: {
    parse: typeof parse;
  };
  export default opentypeDefault;
}

declare module "officeparser" {
  export function parseOfficeAsync(
    file: string | Buffer,
    config?: Record<string, unknown>,
  ): Promise<string>;
  const officeParserDefault: {
    parseOfficeAsync: typeof parseOfficeAsync;
  };
  export default officeParserDefault;
}
