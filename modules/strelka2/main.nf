process STRELKA2_SOMATIC {
    tag "${meta.id}"
    label 'process_high'
    publishDir "${params.outdir}/strelka2", mode: 'copy'

    container 'quay.io/biocontainers/strelka:2.9.10--h9ee0642_1'

    input:
    tuple val(meta), path(tumor_bam), path(tumor_bai), path(normal_bam), path(normal_bai)
    tuple path(ref_fasta), path(ref_fai), path(ref_dict)
    tuple path(target_bed_gz), path(target_bed_tbi)

    output:
    tuple val(meta),
        path("${meta.id}.strelka2.snvs.vcf.gz"),
        path("${meta.id}.strelka2.snvs.vcf.gz.tbi"),
        path("${meta.id}.strelka2.indels.vcf.gz"),
        path("${meta.id}.strelka2.indels.vcf.gz.tbi"), emit: vcf

    script:
    """
    configureStrelkaSomaticWorkflow.py \\
        --tumorBam ${tumor_bam} \\
        --normalBam ${normal_bam} \\
        --referenceFasta ${ref_fasta} \\
        --callRegions ${target_bed_gz} \\
        --exome \\
        --runDir strelka_run

    strelka_run/runWorkflow.py -m local -j ${task.cpus}

    cp strelka_run/results/variants/somatic.snvs.vcf.gz       ${meta.id}.strelka2.snvs.vcf.gz
    cp strelka_run/results/variants/somatic.snvs.vcf.gz.tbi   ${meta.id}.strelka2.snvs.vcf.gz.tbi
    cp strelka_run/results/variants/somatic.indels.vcf.gz     ${meta.id}.strelka2.indels.vcf.gz
    cp strelka_run/results/variants/somatic.indels.vcf.gz.tbi ${meta.id}.strelka2.indels.vcf.gz.tbi
    """
}
