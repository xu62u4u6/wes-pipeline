# Open WES Somatic Pipeline

Modern, portable Nextflow DSL2 pipeline for paired Tumor-Normal WES somatic variant calling and caller benchmarking (**Mutect2** + **Strelka2** + **DeepSomatic**).

Designed as a clean, public, zero-hardcoded-path evolution of ChaoLab's internal WES workflow:

- **Modern preprocessing**: `fastp` + `bwa-mem2` + `samtools markdup` (optional `--skip_bqsr`, default `true` for modern haplotype/DL callers; set `--skip_bqsr false` to reproduce legacy GDC BQSR).
- **Multi-generation somatic callers**: run classic heuristic/haplotype callers (**GATK 4.6 Mutect2** with `LearnReadOrientationModel`, **Strelka2 2.9.10**) alongside deep-learning (**Google DeepSomatic 1.11.0**) on the exact same BAMs.
- **Canonical normalization & ensemble**: `bcftools norm -f <ref> -m -any` left-alignment + harmonized `[NORMAL, TUMOR]` consensus VCF (`pymaftools` compatible).
- **Built-in synthetic benchmark (`-profile test,docker`)**: generates a 500 kb mini-reference with planted somatic SNVs and Indels (1–15 bp), runs end-to-end from FASTQ, and outputs a Precision / Recall / F1 comparison report across **Mutect2**, **Strelka2**, **DeepSomatic**, **Legacy Ensemble (Mutect2 + Strelka2)**, and **Modern Ensemble (>= 2 of 3)**.

## Architecture

```text
Paired Tumor / Normal FASTQ (or BAM)
   │
   ▼  FASTQ_TO_BAM (fastp → bwa-mem2 → samtools markdup → optional BQSR)
   │
   ▼  BAM_TO_VCF
   ├── Mutect2 (GATK 4.6 + LearnReadOrientationModel + FilterMutectCalls)
   ├── Strelka2 (2.9.10 --exome)
   └── DeepSomatic (1.11.0 --model_type=WES)
   │
   ▼  bcftools norm -f <ref> -m -any  →  Ensemble Merge (>= min_callers)
   │
   ▼  Caller Comparison & Truth-Set Benchmark Report (TSV + Markdown)
```

## Requirements

- Nextflow `>= 24.04` (Java 17+)
- Docker or Apptainer / Singularity (all tools use public containers; no manual `docker build` required)

## Quick Start: Built-in Mini-Genome Benchmark

```bash
# 1. Generate synthetic 500 kb reference + Tumor/Normal FASTQ + ground-truth VCF
python3 scripts/generate_synthetic_wes.py --outdir test_data

# 2. Run end-to-end from FASTQ through Mutect2 + Strelka2 + DeepSomatic + Benchmark
nextflow run main.nf -profile test,docker -w /tmp/wes-work

# 3. Inspect comparison report
cat results_test/benchmark/caller_comparison.md
```

## Production Run (Real WES)

Prepare a tab-separated `samplesheet.tsv`:

```tsv
sample_id	tumor_id	normal_id	tumor_fastq_r1	tumor_fastq_r2	normal_fastq_r1	normal_fastq_r2
CASE01	CASE01_T	CASE01_N	/data/CASE01_T_R1.fastq.gz	/data/CASE01_T_R2.fastq.gz	/data/CASE01_N_R1.fastq.gz	/data/CASE01_N_R2.fastq.gz
```

Or start directly from BAM (`--start_stage bam_to_vcf` with `tumor_bam`, `tumor_bai`, `normal_bam`, `normal_bai` columns):

```bash
nextflow run main.nf \
  -profile docker \
  --samplesheet samplesheet.tsv \
  --ref_fasta /path/to/GRCh38.fasta \
  --target_bed /path/to/targets.bed.gz \
  --callers mutect2,strelka2,deepsomatic \
  --outdir results
```

## Key Parameters

| Parameter | Default | Description |
|---|---|---|
| `--start_stage` | `fastq_to_bam` | `fastq_to_bam` or `bam_to_vcf` |
| `--callers` | `mutect2,strelka2,deepsomatic` | Comma-separated callers to execute |
| `--skip_bqsr` | `true` | Skip GATK BQSR (recommended for modern callers; set `false` for legacy GDC parity) |
| `--min_dp` | `20` | Minimum tumor depth in harmonized ensemble filter |
| `--min_ad` | `3` | Minimum tumor alternate read depth |
| `--min_af` | `0.05` | Minimum tumor variant allele frequency |
| `--min_callers` | `2` | Minimum supporting callers for consensus VCF |
| `--truth_vcf` | `null` | Optional ground-truth somatic VCF for Precision/Recall/F1 benchmarking |

## Verified Benchmark Result (`-profile test,docker`)

Verified end-to-end from raw PE150 FASTQ (`SYN01`: 200 kb `chr22`, 15 somatic SNVs + 6 somatic Indels [1–10 bp] + 10 germline het SNPs as negative control; Normal ~45x, Tumor ~80x):

| Method | Total Calls | SNV TP/Truth (F1) | Indel TP/Truth (F1) | Precision | Recall | F1 | Germline Leak |
|---|---:|---|---|---:|---:|---:|---:|
| `mutect2` (GATK 4.6 + LearnReadOrientationModel) | 21 | 15/15 (1.000) | 6/6 (1.000) | 1.000 | 1.000 | **1.000** | 0 |
| `strelka2` (2.9.10 `--exome`) | 21 | 15/15 (1.000) | 6/6 (1.000) | 1.000 | 1.000 | **1.000** | 0 |
| `deepsomatic` (1.11.0 WES) | 20 | 15/15 (1.000) | 5/6 (0.909) | 1.000 | 0.952 | **0.976** | 0 |
| `legacy_ensemble (mutect2+strelka2)` | 21 | 15/15 (1.000) | 6/6 (1.000) | 1.000 | 1.000 | **1.000** | 0 |
| `modern_ensemble (>=2 callers)` | 21 | 15/15 (1.000) | 6/6 (1.000) | 1.000 | 1.000 | **1.000** | 0 |

Note: DeepSomatic conservatively marked one 2-bp deletion (`chr22:44012 TCA>T`, 11 bp downstream of a germline het SNP at `chr22:44001`) as `RefCall`, which was rescued by the `>=2 callers` ensemble. On real FFPE / low-purity / complex-indel WES cohorts, DeepSomatic provides complementary recall and precision against heuristic callers.

## Containers Used (Public)

| Step | Container |
|---|---|
| `fastp` | `quay.io/biocontainers/fastp:0.23.4--hadf994f_3` |
| `bwa-mem2` | `quay.io/biocontainers/bwa-mem2:2.2.1--hd03093a_5` |
| `samtools` / `bcftools` | `staphb/samtools:1.21` / `staphb/bcftools:1.21` |
| `Mutect2` / BED indexing / Python scripts | `broadinstitute/gatk:4.6.1.0` |
| `Strelka2` | `quay.io/biocontainers/strelka:2.9.10--h9ee0642_1` |
| `DeepSomatic` | `google/deepsomatic:1.11.0` |

## License

MIT
