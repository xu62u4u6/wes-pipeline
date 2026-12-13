process BWA_MEM2_INDEX {
    tag "${ref_fasta.name}"
    label 'process_medium'

    container 'quay.io/biocontainers/bwa-mem2:2.2.1--hd03093a_5'

    input:
    path ref_fasta

    output:
    tuple path(ref_fasta), path("${ref_fasta}.*"), emit: index

    script:
    """
    bwa-mem2 index ${ref_fasta}
    """
}

process BWA_MEM2_ALIGN {
    tag "${meta.id}"
    label 'process_high'

    container 'quay.io/biocontainers/bwa-mem2:2.2.1--hd03093a_5'

    input:
    tuple val(meta), path(r1), path(r2)
    tuple path(ref_fasta), path(index_files)

    output:
    tuple val(meta), path("${meta.id}.aligned.sam"), emit: sam

    script:
    def rg = "@RG\\tID:${meta.id}\\tSM:${meta.sm}\\tPL:ILLUMINA\\tLB:${meta.id}"
    """
    bwa-mem2 mem \\
        -t ${task.cpus} \\
        -R '${rg}' \\
        ${ref_fasta} \\
        ${r1} ${r2} \\
        > ${meta.id}.aligned.sam
    """
}
