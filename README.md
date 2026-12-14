# WES Somatic Pipeline

Modern, portable Nextflow DSL2 pipeline for paired Tumor-Normal WES somatic variant calling and caller benchmarking (**Mutect2** + **Strelka2** + **DeepSomatic**).

**Interactive 3-Stage Ablation & SEQC2 All-Chr Benchmark Report**: [https://dionic.xyz/wes-pipeline/](https://dionic.xyz/wes-pipeline/)
**Tool Parameters, Data Sources & Pitfalls Manual**: [https://dionic.xyz/wes-pipeline/tools.html](https://dionic.xyz/wes-pipeline/tools.html)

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

## Real Paired WES 3-Stage Ablation (SEQC2 HCC1395 / HCC1395BL, All-Chr)

Evaluated across all 22 autosomes + sex chromosomes on the exact same paired WES BAMs (FDA SEQC2 benchmark, Fang et al. *Nat Biotechnol* 2021; `GRCh38.d1.vd1`, `exome_v6 ∩ SEQC2 High-Confidence`, **863 official truth variants = 825 SNVs + 38 Indels**, 687 callable at Tumor `DP >= 15`):

| Stage / Strategy | Total | TP | FP | Precision | Recall | F1 | SNV F1 | Indel TP (F1) | Callable R (`DP>=15`) |
|---|---:|---:|---:|---:|---:|---:|---:|---|---:|
| **Stage 1: Full Legacy (No-OB Mutect2 + MuSE PASS + VS hc → legacy merge `DP>=30`)** | 389 | 387 | **2** | **0.995** | 0.448 | **0.618** | 0.626 | 10/38 (0.417) | 0.546 |
| Stage 1b: Legacy Mutect2 single (no `LearnReadOrientationModel`) | 951 | 663 | 288 | 0.697 | 0.768 | 0.731 | 0.737 | 26/38 (0.612) | 0.859 |
| **Stage 2a: Legacy Callers + Modern Norm/Thresholds (M2 OB + MuSE PASS + VS hc)** | 595 | 586 | 9 | 0.985 | 0.679 | **0.804** | 0.811 | 17/38 (0.618) | 0.777 |
| **Stage 2b: Legacy Callers Ceiling (+ MuSE `PASS+Tier1-4`)** | 671 | 622 | 49 | 0.927 | 0.721 | **0.811** | 0.818 | 17/38 (0.618) | 0.830 |
| **Stage 3a: Modern High-Precision (`Mutect2 OB ∩ DeepSomatic`)** | 633 | 628 | **5** | **0.992** | 0.728 | **0.840** | 0.843 | 23/38 (**0.754**) | 0.817 |
| **Stage 3b: Modern Single-Caller (`DeepSomatic 1.11.0-gpu`, ~11 min RTX 2060)** | 696 | 680 | **16** | 0.977 | **0.788** | **0.872** | **0.878** | 24/38 (**0.750**) | **0.869** |
| Modern `>=2/3` (`DeepSomatic + Mutect2 + Strelka2`) | 740 | 672 | 68 | 0.908 | 0.779 | 0.838 | 0.842 | 23/38 (0.754) | 0.869 |
| Modern Union (`DeepSomatic \| Mutect2`) | 834 | 702 | 132 | 0.842 | 0.813 | 0.827 | 0.839 | 27/38 (0.621) | 0.898 |
| Legacy 2-Caller (`Mutect2 ∩ Strelka2`) | 682 | 625 | 57 | 0.916 | 0.724 | 0.809 | 0.812 | 22/38 (0.733) | 0.817 |
| Mutect2 (`GATK 4.6.1.0 + LearnReadOrientationModel`) | 771 | 650 | 121 | 0.843 | 0.753 | 0.796 | 0.805 | 26/38 (0.619) | 0.846 |
| MuSE 2.1.2 (`PASS` / `PASS+Tier1-4`) | 543 / 742 | 533 / 598 | 10 / 144 | 0.982 / 0.806 | 0.618 / 0.693 | 0.758 / 0.745 | 0.779 / 0.763 | 0/38 (0.000) | 0.712 / 0.806 |
| VarScan 2.4.6 (`Somatic.hc` / `All Somatic`) | 670 / 1032 | 551 / 595 | 119 / 437 | 0.822 / 0.577 | 0.638 / 0.690 | 0.719 / 0.628 | 0.738 / 0.667 | 17 / 18 of 38 | 0.737 / 0.796 |
| Strelka2 (`2.9.10 --exome`) | 1613 | 670 | 943 | 0.415 | 0.776 | 0.541 | 0.538 | 24/38 (0.649) | 0.865 |

**Concordance vs. Full Legacy (Stage 1, 389 calls)**:
- `DeepSomatic 1.11.0-gpu` retains **98.7% (384/389)** of legacy calls (100% verified TP, shared VAF **Pearson `r = 0.9959`, `R² = 0.9917`, MAD `0.023`**) and adds **296 verified true positives** (242 at `DP < 30` rescued from legacy's `DP >= 30` cutoff + 54 missed even at `DP >= 30`, including 14 Indels) with only 16 FPs.
- `Mutect2 ∩ DeepSomatic` retains **96.4% (375/389)** of legacy calls (`R² = 0.9919`) and adds **253 verified true positives** (including 13 Indels) with only **5 FPs** exome-wide.
**Methodological Disclosure — DeepSomatic Training Overlap (`chr1` Hold-Out vs. `non-chr1`)**:
- Google's DeepSomatic WES model trained on `HCC1395` `chr2–22, X, Y` and held out **`chr1`** as the unseen evaluation chromosome (`107` truth variants, `4` Indels). Splitting the benchmark reveals genuine training-chromosome inflation alongside true unseen performance:
  - **Held-out `chr1` (107 truth, zero leakage)**: Full Legacy `F1 = 0.671` (`54 TP / 0 FP`), Legacy Callers + Norm `2a` `0.832` (`77 TP / 1 FP`), Legacy Callers Ceiling `2b` `0.851` (`83 TP / 5 FP`), `Mutect2 OB ∩ DeepSomatic` `0.847` (`80 TP / 2 FP`, `P = 0.976`), **`DeepSomatic 1.11.0-gpu` `0.859`** (`85 TP / 6 FP`, `P = 0.934`).
  - **Training chromosomes `non-chr1` (756 truth)**: DeepSomatic FDR is `1.7%` (`10/605`, `F1 = 0.874`) vs. `6.6%` (`6/91`, `F1 = 0.859`) on unseen `chr1`. On unseen `chr1`, single-caller DeepSomatic still ranks #1 (`+0.188 F1` over Full Legacy), but its margin over modernized 3-caller Legacy (`2b`) narrows from `+0.069` to `+0.008`.
- See the interactive 3-stage ablation charts, `chr1` hold-out table, and VAF scatter plot at [dionic.xyz/wes-pipeline](https://dionic.xyz/wes-pipeline/).

## Containers Used (Public)

| Step | Container |
|---|---|
| `fastp` | `quay.io/biocontainers/fastp:0.23.4--hadf994f_3` |
| `bwa-mem2` | `quay.io/biocontainers/bwa-mem2:2.2.1--hd03093a_5` |
| `samtools` / `bcftools` | `staphb/samtools:1.21` / `staphb/bcftools:1.21` |
| `Mutect2` / BED indexing / Python scripts | `broadinstitute/gatk:4.6.1.0` |
| `Strelka2` | `quay.io/biocontainers/strelka:2.9.10--h9ee0642_1` |
| `DeepSomatic` | `google/deepsomatic:1.11.0` (or `:1.11.0-gpu` with `--use_gpu true`) |

## Roadmap / TODO

- [ ] **Independent `sv_itd` subworkflow (`>= 50 bp` Indel / ITD)**: add a dedicated split-read / SV track (`Pindel`, `Manta`, or `ScanITD`) for mid-to-large insertions and tandem duplications (e.g., `FLT3-ITD`) beyond DeepSomatic's ~221 bp small-variant pileup window, kept separate from `< 50 bp` exact-coordinate VCF intersection and benchmarked with `Truvari`.
- [ ] **Independent cross-cancer public benchmarks**: add NIST GIAB **HG008** (pancreatic ductal adenocarcinoma, unseen by DeepSomatic WES) and NYGC **COLO829** (melanoma) validation tables alongside SEQC2 HCC1395.

## License

MIT
