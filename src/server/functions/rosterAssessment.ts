import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { assessmentSourceSchema } from '../../contracts/rosterAssessment'
import { generateRosterAssessment, rosterAssessmentStatus } from '../rosterAssessment'
import { mutationRpc, rpc } from '../rpc'

export const readRosterAssessment = createServerFn({ method: 'GET' })
  .validator(assessmentSourceSchema)
  .handler(({ data }) => rpc(() => rosterAssessmentStatus(data, getRequest())))

export const requestRosterAssessment = createServerFn({ method: 'POST' })
  .validator(assessmentSourceSchema)
  .handler(({ data }) => mutationRpc(() => generateRosterAssessment(data, getRequest())))
