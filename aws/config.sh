#!/bin/bash
# config.sh - variables de AWS. Para usar otro bucket:  BUCKET=otro-nombre ./aws/levantar.sh
export BUCKET="${BUCKET:-vuelos-datalake-itc-2026}"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
export S3="s3://$BUCKET"
export DATALAKE_S3="$S3/datalake"
export CODE_S3="$S3/code"
export LOGS_S3="$S3/logs"
