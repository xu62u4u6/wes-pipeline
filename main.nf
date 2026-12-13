nextflow.enable.dsl = 2

include { FASTQ_TO_BAM } from './subworkflows/fastq_to_bam'
include { BAM_TO_VCF }   from './subworkflows/bam_to_vcf'

workflow {
    if (!params.samplesheet) {
        error "Missing required parameter: --samplesheet"
    }
    if (!params.ref_fasta) {
        error "Missing required parameter: --ref_fasta"
    }

    def rows_ch = Channel
        .fromPath(params.samplesheet, checkIfExists: true)
        .splitCsv(header: true, sep: '\t')
        .map { row ->
            def meta = [
                id       : row.sample_id,
                tumor_id : row.tumor_id,
                normal_id: row.normal_id
            ]
            tuple(meta, row)
        }

    def paired_bam_ch

    if (params.start_stage == 'fastq_to_bam') {
        def tumor_fq = rows_ch.map { meta, row ->
            tuple([id: meta.tumor_id, sm: meta.tumor_id], file(row.tumor_fastq_r1, checkIfExists: true), file(row.tumor_fastq_r2, checkIfExists: true))
        }
        def normal_fq = rows_ch.map { meta, row ->
            tuple([id: meta.normal_id, sm: meta.normal_id], file(row.normal_fastq_r1, checkIfExists: true), file(row.normal_fastq_r2, checkIfExists: true))
        }
        def all_fq = tumor_fq.mix(normal_fq).unique { it[0].id }

        FASTQ_TO_BAM(all_fq)

        def bam_by_id = FASTQ_TO_BAM.out.bam.map { smeta, bam, bai -> tuple(smeta.id, bam, bai) }

        paired_bam_ch = rows_ch
            .map { meta, row -> tuple(meta.tumor_id, meta, meta.normal_id) }
            .combine(bam_by_id, by: 0)
            .map { tid, meta, nid, tbam, tbai -> tuple(nid, meta, tbam, tbai) }
            .combine(bam_by_id, by: 0)
            .map { nid, meta, tbam, tbai, nbam, nbai -> tuple(meta, tbam, tbai, nbam, nbai) }
    } else if (params.start_stage == 'bam_to_vcf') {
        paired_bam_ch = rows_ch.map { meta, row ->
            tuple(
                meta,
                file(row.tumor_bam, checkIfExists: true),
                file(row.tumor_bai, checkIfExists: true),
                file(row.normal_bam, checkIfExists: true),
                file(row.normal_bai, checkIfExists: true)
            )
        }
    } else {
        error "Unsupported --start_stage '${params.start_stage}'. Use 'fastq_to_bam' or 'bam_to_vcf'."
    }

    BAM_TO_VCF(paired_bam_ch)
}
