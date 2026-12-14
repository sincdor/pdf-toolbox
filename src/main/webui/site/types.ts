/** Content types for the public site (landing pages and guides). Not bundled in the app. */
export type Language = 'pt' | 'en';
/** One H2 section of a page: heading plus paragraphs, an unordered list and/or an ordered list. */
export type Block = { h: string; p?: string[]; ul?: string[]; ol?: string[] };
export type ToolPageContent = {
  /** Language-independent id, identical in PT and EN. */
  id: string;
  slug: string;
  /** Embed tool parameter for the deep link into the app, or null to open the app home. */
  app: string | null;
  /** Short name used in links, breadcrumbs and the "other tools" list. */
  name: string;
  /** 50-60 characters, primary keyword first, benefit last. */
  title: string;
  /** 140-160 characters. */
  description: string;
  h1: string;
  intro: string;
  /** Rendered as an ordered list under the "how it works" heading. */
  steps: string[];
  sections: Block[];
  /** 5-8 question/answer pairs. */
  faq: [string, string][];
  /** 3-5 ids of related tool pages. */
  related: string[];
};
export type GuideContent = {
  id: string;
  slug: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  sections: Block[];
  /** Ids of the tool pages this guide links to. */
  tools: string[];
};
