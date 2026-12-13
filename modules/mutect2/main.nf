process PREPARE_REF_DICT {
    tag "${ref_fasta.name}"
    label 'process_low'

    container 'broadinstitute/gatk:4.6.1.0'

    input:
    path ref_fasta

    output:
    path "${ref_fasta.baseName}.dict", emit: dict

    script:
    """
    gatk CreateSequenceDictionary \\
        -R ${ref_fasta} \\
        -O ${ref_fasta.baseName}.dict
    """
}

process GATK_BQSR {
    tag "${meta.id}"
    label 'process_medium'
    publishDir "${params.outdir}/bam", mode: 'copy', pattern: "*.bqsr.bam*"

    container 'broadinstitute/gatk:4.6.1.0'

    input:
    tuple val(meta), path(bam), path(bai)
    path ref_fasta
    tuple path(known_sites), path(known_sites_tbi)

    output:
    tuple val(meta), path("${meta.id}.bqsr.bam"), path("${meta.id}.bqsr.bai"), emit: bam

    script:
    """
    samtools faidx ${ref_fasta} || true
    gatk CreateSequenceDictionary -R ${ref_fasta} -O ${ref_fasta.baseName}.dict || true

    gatk BaseRecalibrator \\
        -R ${ref_fasta} \\
        -I ${bam} \\
        --known-sites ${known_sites} \\
        -O ${meta.id}.recal.table

    gatk ApplyBQSR \\
        -R ${ref_fasta} \\
        -I ${bam} \\
        --bqsr-recal-file ${meta.id}.recal.table \\
        -O ${meta.id}.bqsr.bam
    """
}

process MUTECT2_CALL {
    tag "${meta.id}"
    label 'process_high'
    publishDir "${params.outdir}/mutect2", mode: 'copy', pattern: "*.stats"

    container 'broadinstitute/gatk:4.6.1.0'

    input:
    tuple val(meta), path(tumor_bam), path(tumor_bai), path(normal_bam), path(normal_bai)
    tuple path(ref_fasta), path(ref_fai), path(ref_dict)
    path target_bed
    tuple path(germline_resource), path(germline_tbi)
    tuple path(panel_of_normals), path(pon_tbi)

    output:
    tuple val(meta), path("${meta.id}.mutect2.unfiltered.vcf.gz"), path("${meta.id}.mutect2.unfiltered.vcf.gz.tbi"), path("${meta.id}.mutect2.unfiltered.vcf.gz.stats"), emit: vcf
    tuple val(meta), path("${meta.id}.f1r2.tar.gz"), emit: f1r2

    script:
    def germline_opt = germline_resource.name != 'NO_GERMLINE' ? "--germline-resource ${germline_resource}" : ""
    def pon_opt      = panel_of_normals.name  != 'NO_PON'      ? "-pon ${panel_of_normals}" : ""
    """
    gatk --java-options "-Xmx8g" Mutect2 \\
        -R ${ref_fasta} \\
        -I ${tumor_bam} \\
        -I ${normal_bam} \\
        -normal ${meta.normal_id} \\
        -L ${target_bed} \\
        ${germline_opt} \\
        ${pon_opt} \\
        --f1r2-tar-gz ${meta.id}.f1r2.tar.gz \\
        --native-pair-hmm-threads ${task.cpus} \\
        -O ${meta.id}.mutect2.unfiltered.vcf.gz
    """
}

process MUTECT2_LEARN_OB {
    tag "${meta.id}"
    label 'process_low'

    container 'broadinstitute/gatk:4.6.1.0'

    input:
    tuple val(meta), path(f1r2)

    output:
    tuple val(meta), path("${meta.id}.read-orientation-model.tar.gz"), emit: priors

    script:
    """
    gatk LearnReadOrientationModel \\
        -I ${f1r2} \\
        -O ${meta.id}.read-orientation-model.tar.gz
    """
}

process MUTECT2_FILTER {
    tag "${meta.id}"
    label 'process_medium'
    publishDir "${params.outdir}/mutect2", mode: 'copy', pattern: "*.filtered.vcf.gz*"

    container 'broadinstitute/gatk:4.6.1.0'

    input:
    tuple val(meta), path(unfiltered_vcf), path(unfiltered_tbi), path(vcf_stats), path(ob_priors)
    tuple path(ref_fasta), path(ref_fai), path(ref_dict)

    output:
    tuple val(meta), path("${meta.id}.mutect2.filtered.vcf.gz"), path("${meta.id}.mutect2.filtered.vcf.gz.tbi"), emit: vcf

    script:
    """
    gatk FilterMutectCalls \\
        -R ${ref_fasta} \\
        -V ${unfiltered_vcf} \\
        --stats ${vcf_stats} \\
        --ob-priors ${ob_priors} \\
        -O ${meta.id}.mutect2.filtered.vcf.gz
    """
}
