process FASTP {
    tag "${meta.id}"
    label 'process_medium'
    publishDir "${params.outdir}/qc/fastp", mode: 'copy', pattern: "*.{html,json}"

    container 'quay.io/biocontainers/fastp:0.23.4--hadf994f_3'

    input:
    tuple val(meta), path(r1), path(r2)

    output:
    tuple val(meta), path("${meta.id}_R1.trimmed.fastq.gz"), path("${meta.id}_R2.trimmed.fastq.gz"), emit: reads
    path "${meta.id}.fastp.html", emit: html
    path "${meta.id}.fastp.json", emit: json

    script:
    """
    fastp \\
        -i ${r1} \\
        -I ${r2} \\
        -o ${meta.id}_R1.trimmed.fastq.gz \\
        -O ${meta.id}_R2.trimmed.fastq.gz \\
        --detect_adapter_for_pe \\
        --thread ${task.cpus} \\
        --html ${meta.id}.fastp.html \\
        --json ${meta.id}.fastp.json
    """
}
