export const CANDIDATE_KINDS = ["recommend", "compare", "howto", "price", "other"] as const;
export type CandidateKind = (typeof CANDIDATE_KINDS)[number];

export type Candidate = {
  text: string;
  tags: string[];
  kind: CandidateKind;
  source: "template" | "generated";
};

export type SiteInfo = {
  url: string;
  title: string | null;
  description: string | null;
  headings: string[];
};

export type SuggestInput = {
  companyName: string;
  industry: string;
  site: SiteInfo | null;
  competitors: string[];
  count: number;
};
