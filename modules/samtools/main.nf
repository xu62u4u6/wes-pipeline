process PREPARE_REF_FAI {
    tag "${ref_fasta.name}"
    label 'process_low'

    container 'staphb/samtools:1.21'

    input:
    path ref_fasta

    output:
    tuple path(ref_fasta), path("${ref_fasta}.fai"), emit: fai

    script:
    """
    samtools faidx ${ref_fasta}
    """
}

process PREPARE_BED {
    tag "${bed_or_fai.name}"
    label 'process_low'

    container 'broadinstitute/gatk:4.6.1.0'

    input:
    path bed_or_fai
    val is_bed

    output:
    tuple path("prepared.targets.bed"), path("prepared.targets.bed.gz"), path("prepared.targets.bed.gz.tbi"), emit: bed

    script:
    if (is_bed) {
        """
        if [[ "${bed_or_fai}" == *.gz ]]; then
            gzip -dc ${bed_or_fai} | cut -f1-3 | sort -k1,1 -k2,2n > prepared.targets.bed
        else
            cut -f1-3 ${bed_or_fai} | sort -k1,1 -k2,2n > prepared.targets.bed
        fi
        bgzip -c prepared.targets.bed > prepared.targets.bed.gz
        tabix -p bed prepared.targets.bed.gz
        """
    } else {
        """
        awk '{print \$1"\\t0\\t"\$2}' ${bed_or_fai} > prepared.targets.bed
        bgzip -c prepared.targets.bed > prepared.targets.bed.gz
        tabix -p bed prepared.targets.bed.gz
        """
    }
}

process SAMTOOLS_MARKDUP {
    tag "${meta.id}"
    label 'process_medium'
    publishDir "${params.outdir}/bam", mode: 'copy', pattern: "*.markdup.bam*"

    container 'staphb/samtools:1.21'

    input:
    tuple val(meta), path(sam)

    output:
    tuple val(meta), path("${meta.id}.markdup.bam"), path("${meta.id}.markdup.bam.bai"), emit: bam

    script:
    """
    samtools sort -n -@ ${task.cpus} -o ${meta.id}.namesort.bam ${sam}
    samtools fixmate -m -@ ${task.cpus} ${meta.id}.namesort.bam ${meta.id}.fixmate.bam
    samtools sort -@ ${task.cpus} -o ${meta.id}.coordsort.bam ${meta.id}.fixmate.bam
    samtools markdup -@ ${task.cpus} ${meta.id}.coordsort.bam ${meta.id}.markdup.bam
    samtools index -@ ${task.cpus} ${meta.id}.markdup.bam
    rm -f ${meta.id}.namesort.bam ${meta.id}.fixmate.bam ${meta.id}.coordsort.bam
    """
}

process SAMTOOLS_STATS {
    tag "${meta.id}"
    label 'process_low'
    publishDir "${params.outdir}/qc/samtools", mode: 'copy'

    container 'staphb/samtools:1.21'

    input:
    tuple val(meta), path(bam), path(bai)

    output:
    tuple val(meta), path("${meta.id}.flagstat.txt"), path("${meta.id}.stats.txt"), emit: stats

    script:
    """
    samtools flagstat ${bam} > ${meta.id}.flagstat.txt
    samtools stats ${bam} > ${meta.id}.stats.txt
    """
}
