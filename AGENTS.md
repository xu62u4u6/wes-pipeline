# AGENTS.md

## Scope & Hygiene
- Public open-source repository: **never** commit private lab paths (`/home/data/...`), HPC project IDs, patient/sample IDs, credentials, or large binary data files (`*.bam`, `*.fastq.gz`, `*.fasta`, `work/`, `results*/`).
- Keep all tool containers public (DockerHub / `quay.io/biocontainers` / `staphb`) so any user can run `-profile test,docker` without building local images.

## Bioinfo Correctness Rules
- Always pass `-f <ref_fasta>` to `bcftools norm -m -any` for left-alignment before cross-caller comparison.
- Normalize sample column order to `[NORMAL, TUMOR]` with explicit `DP/AD/AF` in harmonized ensemble output.
- Verify any Python/Nextflow change against the synthetic truth-set test (`scripts/generate_synthetic_wes.py` + `scripts/benchmark_callers.py`).
