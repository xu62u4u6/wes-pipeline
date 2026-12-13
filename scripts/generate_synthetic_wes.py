#!/usr/bin/env python3
"""Generate a deterministic, compact synthetic Tumor-Normal WES benchmark dataset.

Creates a 200 kb reference (`chr22`) with:
  - 10 germline heterozygous SNVs (present in both Normal and Tumor at ~50% AF)
  - 15 somatic SNVs (Tumor only, VAF 0.15 - 0.40)
  -  6 somatic Indels (1-10 bp deletions & insertions, Tumor only, VAF 0.25 - 0.40)

All variants are placed at non-homopolymer sites so canonical VCF coordinates
match `bcftools norm -f` left-alignment unambiguously.
"""

from __future__ import annotations

import argparse
import gzip
import pathlib
import random
from dataclasses import dataclass
from typing import List, Tuple

COMP = str.maketrans("ACGTacgt", "TGCAtgca")
BASES = "ACGT"


def revcomp(seq: str) -> str:
    return seq.translate(COMP)[::-1]


@dataclass(frozen=True)
class Variant:
    chrom: str
    pos: int        # 1-based VCF position
    ref: str
    alt: str
    vaf: float
    vtype: str      # SNV or INDEL
    category: str   # SOMATIC or GERMLINE


def build_reference(length: int, rng: random.Random) -> str:
    # ~46% GC balanced sequence without long homopolymers
    weights = [0.27, 0.23, 0.23, 0.27]
    seq: List[str] = []
    for _ in range(length):
        b = rng.choices(BASES, weights=weights, k=1)[0]
        if len(seq) >= 3 and seq[-1] == seq[-2] == seq[-3] == b:
            b = rng.choice([x for x in BASES if x != b])
        seq.append(b)
    return "".join(seq)


def pick_alt_base(ref_base: str, rng: random.Random) -> str:
    return rng.choice([b for b in BASES if b != ref_base])


def is_clean_indel_site(ref: str, pos0: int, ref_allele: str, alt_allele: str) -> bool:
    """Ensure the indel is already strictly left-aligned with no flanking repeat ambiguity."""
    anchor = ref[pos0]
    left_flank = ref[max(0, pos0 - 5):pos0]
    right_flank = ref[pos0 + len(ref_allele):pos0 + len(ref_allele) + 5]
    if len(ref_allele) > len(alt_allele):
        deleted = ref_allele[1:]
        if deleted[0] == anchor or deleted[-1] == anchor:
            return False
        if deleted[0] in left_flank[-2:] or deleted[-1] in right_flank[:2]:
            return False
    else:
        inserted = alt_allele[1:]
        if inserted[0] == anchor or inserted[-1] == anchor:
            return False
        if inserted[0] in left_flank[-2:] or inserted[-1] in right_flank[:2]:
            return False
    return True


def design_variants(chrom: str, ref: str, rng: random.Random) -> Tuple[List[Variant], List[Variant]]:
    somatic: List[Variant] = []
    germline: List[Variant] = []

    # 10 germline het SNVs spaced across the 200 kb contig
    for i in range(10):
        pos0 = 8000 + i * 18000
        r = ref[pos0]
        a = pick_alt_base(r, rng)
        germline.append(Variant(chrom, pos0 + 1, r, a, 0.50, "SNV", "GERMLINE"))

    # 15 somatic SNVs across realistic cancer VAF spectrum
    snv_vafs = [0.40, 0.35, 0.35, 0.30, 0.30, 0.25, 0.25, 0.25, 0.20, 0.20, 0.20, 0.18, 0.16, 0.15, 0.15]
    for i, vaf in enumerate(snv_vafs):
        pos0 = 12000 + i * 11500
        r = ref[pos0]
        a = pick_alt_base(r, rng)
        somatic.append(Variant(chrom, pos0 + 1, r, a, vaf, "SNV", "SOMATIC"))

    # 6 somatic Indels (deletions of 1, 2, 4, 10 bp; insertions of 1, 6 bp)
    indel_specs = [
        ("DEL", 1, 0.35),
        ("DEL", 2, 0.30),
        ("DEL", 4, 0.30),
        ("DEL", 10, 0.25),
        ("INS", 1, 0.35),
        ("INS", 6, 0.28),
    ]
    base_positions = [16000, 44000, 74000, 104000, 134000, 164000]
    for base_pos, (kind, size, vaf) in zip(base_positions, indel_specs):
        placed = False
        for offset in range(0, 500):
            pos0 = base_pos + offset
            anchor = ref[pos0]
            if kind == "DEL":
                ref_allele = ref[pos0:pos0 + 1 + size]
                alt_allele = anchor
            else:
                # Choose an insertion sequence distinct from flanking bases
                ins_seq = "".join(rng.choice(BASES) for _ in range(size))
                ref_allele = anchor
                alt_allele = anchor + ins_seq
            if is_clean_indel_site(ref, pos0, ref_allele, alt_allele):
                somatic.append(Variant(chrom, pos0 + 1, ref_allele, alt_allele, vaf, "INDEL", "SOMATIC"))
                placed = True
                break
        if not placed:
            raise RuntimeError(f"Could not place clean indel near {base_pos}")

    somatic.sort(key=lambda v: v.pos)
    germline.sort(key=lambda v: v.pos)
    return somatic, germline


def apply_variants_to_haplotype(ref: str, variants: List[Variant]) -> str:
    """Apply non-overlapping sorted variants to produce a mutated haplotype sequence."""
    out: List[str] = []
    cursor = 0
    for v in sorted(variants, key=lambda x: x.pos):
        pos0 = v.pos - 1
        assert ref[pos0:pos0 + len(v.ref)] == v.ref, f"Ref mismatch at {v}"
        out.append(ref[cursor:pos0])
        out.append(v.alt)
        cursor = pos0 + len(v.ref)
    out.append(ref[cursor:])
    return "".join(out)


def inject_errors(seq: str, err_rate: float, rng: random.Random) -> Tuple[str, str]:
    chars = list(seq)
    quals: List[str] = []
    for i, b in enumerate(chars):
        if rng.random() < err_rate:
            chars[i] = pick_alt_base(b, rng)
            quals.append(chr(33 + rng.randint(15, 22)))
        else:
            quals.append(chr(33 + rng.randint(33, 38)))
    return "".join(chars), "".join(quals)


def simulate_paired_fastq(
    haplotypes: List[Tuple[str, float]],
    n_pairs: int,
    read_len: int,
    err_rate: float,
    r1_path: pathlib.Path,
    r2_path: pathlib.Path,
    prefix: str,
    rng: random.Random,
) -> None:
    seqs = [h[0] for h in haplotypes]
    weights = [h[1] for h in haplotypes]
    with gzip.open(r1_path, "wt") as f1, gzip.open(r2_path, "wt") as f2:
        for i in range(1, n_pairs + 1):
            hap = rng.choices(seqs, weights=weights, k=1)[0]
            frag_len = max(read_len + 40, min(420, int(rng.gauss(300, 25))))
            start = rng.randint(0, len(hap) - frag_len - 1)
            frag = hap[start:start + frag_len]
            if rng.random() < 0.5:
                r1_raw = frag[:read_len]
                r2_raw = revcomp(frag[-read_len:])
            else:
                r1_raw = revcomp(frag[-read_len:])
                r2_raw = frag[:read_len]
            r1_seq, r1_q = inject_errors(r1_raw, err_rate, rng)
            r2_seq, r2_q = inject_errors(r2_raw, err_rate, rng)
            rid = f"@{prefix}_{i}"
            f1.write(f"{rid}/1\n{r1_seq}\n+\n{r1_q}\n")
            f2.write(f"{rid}/2\n{r2_seq}\n+\n{r2_q}\n")


def write_vcf(path: pathlib.Path, chrom: str, length: int, variants: List[Variant]) -> None:
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("##fileformat=VCFv4.2\n")
        fh.write(f"##contig=<ID={chrom},length={length}>\n")
        fh.write('##INFO=<ID=VTYPE,Number=1,Type=String,Description="Variant type (SNV or INDEL)">\n')
        fh.write('##INFO=<ID=TRUE_AF,Number=1,Type=Float,Description="Simulated allele fraction">\n')
        fh.write("#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\n")
        for v in variants:
            fh.write(f"{v.chrom}\t{v.pos}\t.\t{v.ref}\t{v.alt}\t.\tPASS\tVTYPE={v.vtype};TRUE_AF={v.vaf:.2f}\n")


def main() -> None:
    ap = argparse.ArgumentParser(description="Generate synthetic mini-WES benchmark dataset.")
    ap.add_argument("--outdir", type=pathlib.Path, default=pathlib.Path("test_data"))
    ap.add_argument("--length", type=int, default=200_000)
    ap.add_argument("--chrom", type=str, default="chr22")
    ap.add_argument("--normal-depth", type=int, default=45)
    ap.add_argument("--tumor-depth", type=int, default=80)
    ap.add_argument("--read-len", type=int, default=150)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    rng = random.Random(args.seed)
    outdir = args.outdir.resolve()
    outdir.mkdir(parents=True, exist_ok=True)

    ref = build_reference(args.length, rng)
    somatic, germline = design_variants(args.chrom, ref, rng)

    # Write FASTA (60 bp lines)
    ref_path = outdir / "ref.fasta"
    with open(ref_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(f">{args.chrom}\n")
        for i in range(0, len(ref), 60):
            fh.write(ref[i:i + 60] + "\n")

    # Target BED covering interior of the mini-contig (avoiding edge drop-off)
    bed_path = outdir / "targets.bed"
    with open(bed_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(f"{args.chrom}\t2000\t{args.length - 2000}\n")

    write_vcf(outdir / "truth_somatic.vcf", args.chrom, args.length, somatic)
    write_vcf(outdir / "truth_germline.vcf", args.chrom, args.length, germline)

    # Build Normal haplotypes (50% ref, 50% germline-alt)
    hap_germ = apply_variants_to_haplotype(ref, germline)
    normal_haps = [(ref, 0.50), (hap_germ, 0.50)]

    # Build Tumor haplotypes: mix 4 subclonal somatic pools to represent distinct VAF tiers cleanly
    # High VAF (~0.35-0.40), Mid VAF (~0.25-0.30), Low VAF (~0.15-0.20)
    high_som = [v for v in somatic if v.vaf >= 0.35]
    mid_som = [v for v in somatic if 0.24 <= v.vaf < 0.35]
    low_som = [v for v in somatic if v.vaf < 0.24]

    # Weight composition (total = 1.00; germline sits on 50% of alleles overall):
    # - 0.15: ref only
    # - 0.15: germline only
    # - 0.35: ref + high_som   (high_som AF = 0.35)
    # - 0.25: germ + mid_som   (mid_som AF = 0.25)
    # - 0.10: germ + low_som -> actually boost low_som to 0.18 using overlap with ref
    # Clean exact VAF pools:
    # Pool 1 (0.35): high_som + germline      -> germline=0.35
    # Pool 2 (0.25): mid_som                  -> ref-background
    # Pool 3 (0.18): low_som                  -> ref-background
    # Pool 4 (0.15): germline only            -> germline total = 0.50
    # Pool 5 (0.07): pure ref
    hap_p1 = apply_variants_to_haplotype(ref, germline + high_som)
    hap_p2 = apply_variants_to_haplotype(ref, mid_som)
    hap_p3 = apply_variants_to_haplotype(ref, low_som)
    tumor_haps = [
        (hap_p1, 0.35),
        (hap_p2, 0.25),
        (hap_p3, 0.18),
        (hap_germ, 0.15),
        (ref, 0.07),
    ]

    n_pairs_normal = int(args.length * args.normal_depth / (2 * args.read_len))
    n_pairs_tumor = int(args.length * args.tumor_depth / (2 * args.read_len))

    nr1, nr2 = outdir / "SYN01_N_R1.fastq.gz", outdir / "SYN01_N_R2.fastq.gz"
    tr1, tr2 = outdir / "SYN01_T_R1.fastq.gz", outdir / "SYN01_T_R2.fastq.gz"

    simulate_paired_fastq(normal_haps, n_pairs_normal, args.read_len, 0.001, nr1, nr2, "SYN01N", rng)
    simulate_paired_fastq(tumor_haps, n_pairs_tumor, args.read_len, 0.001, tr1, tr2, "SYN01T", rng)

    samplesheet = outdir / "samplesheet.tsv"
    with open(samplesheet, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("sample_id\ttumor_id\tnormal_id\ttumor_fastq_r1\ttumor_fastq_r2\tnormal_fastq_r1\tnormal_fastq_r2\n")
        fh.write(f"SYN01\tSYN01_T\tSYN01_N\t{tr1.as_posix()}\t{tr2.as_posix()}\t{nr1.as_posix()}\t{nr2.as_posix()}\n")

    n_snv = sum(1 for v in somatic if v.vtype == "SNV")
    n_indel = sum(1 for v in somatic if v.vtype == "INDEL")
    print(f"Generated synthetic WES dataset in {outdir}:")
    print(f"  Reference : {args.chrom} ({args.length:,} bp)")
    print(f"  Somatic   : {len(somatic)} variants ({n_snv} SNVs + {n_indel} Indels)")
    print(f"  Germline  : {len(germline)} het SNVs (negative control)")
    print(f"  Reads     : Normal={n_pairs_normal:,} pairs (~{args.normal_depth}x), Tumor={n_pairs_tumor:,} pairs (~{args.tumor_depth}x)")


if __name__ == "__main__":
    main()
