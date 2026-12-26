import type {Bucket} from './buckets'
import type {AllocationEvidence,FactorWeights} from './allocation-evidence'
import type {AllocationFilterGroup} from './allocation-filters'
import type {ResearchCandidate} from './allocation-research'
export interface AllocationWorkspace {
 weights:Partial<Record<Bucket,FactorWeights>>;evidence:AllocationEvidence[];candidates:ResearchCandidate[]
 groups:AllocationFilterGroup[];active:AllocationFilterGroup|null;smaWindow:50|100|200;returnWindow:'return12m'|'return24m'
}
export const EMPTY_ALLOCATION_WORKSPACE:AllocationWorkspace={weights:{},evidence:[],candidates:[],groups:[],active:null,smaWindow:200,returnWindow:'return12m'}
