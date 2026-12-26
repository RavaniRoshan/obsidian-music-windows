export type OpenRequest = { type: 'url'; url: string } | { type: 'file'; path: string } | { type: 'action'; action: string }
