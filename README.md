# Open WES Somatic Pipeline

Modern, portable Nextflow DSL2 pipeline for paired Tumor-Normal WES somatic variant calling and caller benchmarking (**Mutect2** + **Strelka2** + **DeepSomatic**).

**Interactive Legacy vs. Modern Comparison & SEQC2 All-Chr Benchmark Report**: [https://xu62u4u6.github.io/wes-pipeline/](https://xu62u4u6.github.io/wes-pipeline/)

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
| `--use_gpu` | `false` | Use `google/deepsomatic:1.11.0-gpu` with `--gpus all` (auto-mounts `/usr/lib/wsl/lib` on WSL2) |
| `--deepsomatic_call_args` | `batch_size=256,writer_threads=2` | Extra `--call_variants_extra_args` tuned for 6 GB+ consumer GPUs (e.g., RTX 2060) |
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

## Real Paired WES Benchmark (SEQC2 HCC1395 / HCC1395BL, All-Chr)

Evaluated across all 22 autosomes + sex chromosomes on the exact same paired WES BAMs (`GRCh38.d1.vd1`, `exome_v6 ∩ SEQC2 High-Confidence`, **863 official truth variants = 825 SNVs + 38 Indels**, 687 callable at Tumor `DP >= 15`), with every caller normalized via `bcftools norm -f <ref> -m -any`:

| Strategy / Caller | Total | TP | FP | Precision | Recall | F1 | SNV F1 | Indel TP (F1) | Callable R (`DP>=15`) |
|---|---:|---:|---:|---:|---:|---:|---:|---|---:|
| **DeepSomatic 1.11.0-gpu (single, ~11 min RTX 2060)** | 696 | 680 | **16** | 0.977 | 0.788 | **0.872** | **0.878** | 24/38 (**0.750**) | **0.869** |
| **Mutect2 ∩ DeepSomatic (Modern High-Precision)** | 633 | 628 | **5** | **0.992** | 0.728 | **0.840** | 0.843 | 23/38 (**0.754**) | 0.817 |
| Modern `>=2/3` (`DeepSomatic + Mutect2 + Strelka2`) | 740 | 672 | 68 | 0.908 | 0.779 | 0.838 | 0.842 | 23/38 (0.754) | 0.869 |
| Modern Union (`DeepSomatic \| Mutect2`) | 834 | 702 | 132 | 0.842 | 0.813 | 0.827 | 0.839 | 27/38 (0.621) | 0.898 |
| Legacy ASC `>=2/3` (`M2 + MuSE T1-4 + VarScan2 hc`) | 671 | 622 | 49 | 0.927 | 0.721 | 0.811 | 0.818 | 17/38 (0.618) | 0.830 |
| Legacy 2-Caller (`Mutect2 ∩ Strelka2`) | 682 | 625 | 57 | 0.916 | 0.724 | 0.809 | 0.812 | 22/38 (0.733) | 0.817 |
| Legacy ASC Strict `>=2/3` (`M2 + MuSE PASS + VS hc`) | 595 | 586 | 9 | 0.985 | 0.679 | 0.804 | 0.811 | 17/38 (0.618) | 0.777 |
| Mutect2 (`GATK 4.6.1.0 + LearnReadOrientationModel`) | 771 | 650 | 121 | 0.843 | 0.753 | 0.796 | 0.805 | 26/38 (0.619) | 0.846 |
| MuSE 2.1.2 (`PASS`) | 543 | 533 | 10 | 0.982 | 0.618 | 0.758 | 0.779 | 0/38 (0.000) | 0.712 |
| MuSE 2.1.2 (`PASS + Tier1-4`) | 742 | 598 | 144 | 0.806 | 0.693 | 0.745 | 0.763 | 0/38 (0.000) | 0.806 |
| VarScan 2.4.6 (`Somatic.hc`) | 670 | 551 | 119 | 0.822 | 0.638 | 0.719 | 0.738 | 17/38 (0.395) | 0.737 |
| VarScan 2.4.6 (`All Somatic`) | 1032 | 595 | 437 | 0.577 | 0.690 | 0.628 | 0.667 | 18/38 (0.218) | 0.796 |
| Strelka2 (`2.9.10 --exome`) | 1613 | 670 | 943 | 0.415 | 0.776 | 0.541 | 0.538 | 24/38 (0.649) | 0.865 |

> Note: Even under a best-case handicap for the legacy ensemble (upgrading its Mutect2 arm to GATK 4.6 + `LearnReadOrientationModel` + gnomAD + PoN, scoping VarScan2 to target BED + `Somatic.hc`, and normalizing all VCFs with `bcftools norm`), single-caller **DeepSomatic** beats Legacy ASC `>=2/3` by `+0.061 F1` with `3.1x` fewer false positives (`16 vs 49`). See the interactive report at [xu62u4u6.github.io/wes-pipeline](https://xu62u4u6.github.io/wes-pipeline/) for full methodology and charts.

## Containers Used (Public)

| Step | Container |
|---|---|
| `fastp` | `quay.io/biocontainers/fastp:0.23.4--hadf994f_3` |
| `bwa-mem2` | `quay.io/biocontainers/bwa-mem2:2.2.1--hd03093a_5` |
| `samtools` / `bcftools` | `staphb/samtools:1.21` / `staphb/bcftools:1.21` |
| `Mutect2` / BED indexing / Python scripts | `broadinstitute/gatk:4.6.1.0` |
| `Strelka2` | `quay.io/biocontainers/strelka:2.9.10--h9ee0642_1` |
| `DeepSomatic` | `google/deepsomatic:1.11.0` (or `:1.11.0-gpu` with `--use_gpu true`) |

## License

MIT
