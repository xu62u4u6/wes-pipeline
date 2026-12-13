include { FASTP }                                       from '../modules/fastp/main'
include { BWA_MEM2_INDEX; BWA_MEM2_ALIGN }              from '../modules/bwa_mem2/main'
include { SAMTOOLS_MARKDUP; SAMTOOLS_STATS }            from '../modules/samtools/main'
include { GATK_BQSR }                                   from '../modules/mutect2/main'

workflow FASTQ_TO_BAM {
    take:
    sample_ch   // tuple(meta, r1, r2)

    main:
    def ref_fasta = file(params.ref_fasta, checkIfExists: true)

    BWA_MEM2_INDEX(Channel.value(ref_fasta))

    FASTP(sample_ch)

    BWA_MEM2_ALIGN(
        FASTP.out.reads,
        BWA_MEM2_INDEX.out.index
    )

    SAMTOOLS_MARKDUP(BWA_MEM2_ALIGN.out.sam)

    def final_bam_ch
    if (!params.skip_bqsr && params.known_sites) {
        def known_sites = file(params.known_sites, checkIfExists: true)
        def known_tbi   = file("${params.known_sites}.tbi", checkIfExists: true)
        GATK_BQSR(
            SAMTOOLS_MARKDUP.out.bam,
            Channel.value(ref_fasta),
            Channel.value([known_sites, known_tbi])
        )
        final_bam_ch = GATK_BQSR.out.bam
    } else {
        final_bam_ch = SAMTOOLS_MARKDUP.out.bam
    }

    SAMTOOLS_STATS(final_bam_ch)

    emit:
    bam   = final_bam_ch
    stats = SAMTOOLS_STATS.out.stats
}
